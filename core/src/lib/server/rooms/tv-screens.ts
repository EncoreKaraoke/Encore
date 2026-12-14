// The room's screens, for the host's Screens page (proposal 34): every `/tv` open in a room, its name, whether it is
// the TV, and how far a copy runs from the TV's clock. See docs/SERVER.md#screens.

import { capText, foldText, TV_SHOWS, type TvShow } from '../../contract';
import type { PersonRef } from '../../contract/roles';
import { SCREEN_NAME_MAX, type Screen } from '../../contract/screens';
import type { TvReload } from '../../contract/state';
import type { ScreenRow as ScreenView } from '../../screens';

export { SCREEN_NAME_MAX };
/** D-41: a screen whose socket dropped reads `reconnecting` this long, then `not-connected`. */
export const RECONNECTING_MS = 30_000;
/** D-41: past this drift a screen is `behind` and its card offers Fix. */
export const BEHIND_MS = 300;
/** A copy's drift report older than this is not shown: it has stopped following (its TV dropped, or it paused). */
export const DRIFT_FRESH_MS = 10_000;
/** A screen opened this recently that nobody has named yet is the page's new arrival. */
export const NEW_SCREEN_MS = 60_000;
/** A drift past this is not a measurement; the copy is lost and will seek. */
const DRIFT_MAX_MS = 60_000;
/** Cookieless sockets (a script, a browser with cookies off) can never hold the seat, so only they are capped. A
 *  cookie is free to mint, so a cap on screens with one could never hold back a script, only refuse a real TV. The
 *  cap is `ENCORE_MAX_SCREENS` (`maxScreens`); this is its default. */
export const MAX_COOKIELESS_SCREENS = 4;
/** A closed screen's number and name are kept this long, so it comes back as itself; then they are dropped. */
export const REMEMBER_MS = 24 * 60 * 60 * 1000;
/** And at most this many closed screens are remembered, oldest dropped first, however many cookies were minted. */
export const REMEMBER_MAX = 64;

type Socket = { key: number; screenId: string; tvId?: string; openedAt: number; driftMs?: number; driftAt?: number };
type Room = {
	sockets: Socket[];
	names: Map<string, string>;
	numbers: Map<string, number>;
	/** What each screen shows, when it is not the whole stage. Kept and dropped with its name. */
	shows: Map<string, TvShow>;
	/** When each remembered screen was last open. */
	seen: Map<string, number>;
	/** D-47: the screens whose sound is blocked, as each last said (`tv:audio`). */
	blocked: Set<string>;
	/** D-47: one reload asked for while the screen was away, newest wins. */
	reloads: Map<string, TvReload>;
	/** D-41: when each remembered screen first joined tonight. */
	joined: Map<string, number>;
	/** D-41: screens taken out tonight, and who took them out; they stay out across reconnects until a restore. */
	removed: Map<string, PersonRef | undefined>;
	/** D-41: when a screen's last socket dropped. */
	dropped: Map<string, number>;
	/** D-41: a resync's window, until this time. */
	syncing: Map<string, number>;
};

/** D-47: a reload queued for a screen that is away longer than this is dropped; it has almost certainly reloaded. */
export const PENDING_RELOAD_MS = 10 * 60_000;
/** D-47 `TvScreenState.limit`: `ENCORE_MAX_SCREENS`, read at boot; default 4, 0 = no cap. */
export function maxScreens(env: string | undefined = process.env.ENCORE_MAX_SCREENS): number {
	const n = Number(env);
	return env !== undefined && env !== '' && Number.isInteger(n) && n >= 0 ? n : MAX_COOKIELESS_SCREENS;
}

/** Trim, fold whitespace and drop control characters; null when nothing is left. */
export function cleanScreenName(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const name = capText(foldText(raw), SCREEN_NAME_MAX).trim();
	return name || null;
}

/** D-41: whether a requested name is longer than a screen name may be, once folded the way it is stored. */
export function screenNameTooLong(raw: string): boolean {
	return foldText(raw).length > SCREEN_NAME_MAX;
}

/** A layout from a URL or a request body, or null when it is not one. */
export function parseTvShow(raw: unknown): TvShow | null {
	return TV_SHOWS.find((s) => s === raw) ?? null;
}

export class TvScreens {
	#rooms = new Map<string, Room>();
	#now: () => number;
	/** How many cookieless screens may be open at once; 0 = no cap, so `too-many` never happens (D-47). */
	readonly limit: number;
	constructor(now: () => number, limit: number = maxScreens()) {
		this.#now = now;
		this.limit = limit;
	}

	#room(roomId: string): Room {
		let r = this.#rooms.get(roomId);
		if (!r)
			this.#rooms.set(
				roomId,
				(r = {
					sockets: [],
					names: new Map(),
					numbers: new Map(),
					shows: new Map(),
					seen: new Map(),
					blocked: new Set(),
					reloads: new Map(),
					joined: new Map(),
					removed: new Map(),
					dropped: new Map(),
					syncing: new Map()
				})
			);
		return r;
	}

	/** Whether a new screen would be one too many: only a cookieless one ever is. */
	isFull(roomId: string, tvId: string | undefined): boolean {
		const r = this.#rooms.get(roomId);
		return this.limit > 0 && !tvId && !!r && r.sockets.filter((s) => !s.tvId).length >= this.limit;
	}

	/** `urlShow`: the `?show=` the screen was opened with. It seeds a screen with no layout yet, so a bookmarked
	 *  `/tv?show=words` opens as one, and a layout the host chose later survives the screen's reloads. */
	connect(roomId: string, key: number, tvId: string | undefined, urlShow: TvShow | null = null): void {
		const r = this.#room(roomId);
		const screenId = tvId ?? `s${key}`;
		r.sockets.push({ key, screenId, tvId, openedAt: this.#now() });
		this.#prune(r);
		if (!r.numbers.has(screenId)) r.numbers.set(screenId, this.#lowestFree(r));
		if (urlShow && !r.shows.has(screenId)) r.shows.set(screenId, urlShow);
		r.seen.set(screenId, this.#now());
		if (!r.joined.has(screenId)) r.joined.set(screenId, this.#now());
		r.dropped.delete(screenId);
	}

	/** What the screen shows (the whole stage unless set). */
	show(roomId: string, screenId: string): TvShow {
		return this.#rooms.get(roomId)?.shows.get(screenId) ?? 'all';
	}

	/** False when the room has no such screen tonight. */
	setShow(roomId: string, screenId: string, show: TvShow): boolean {
		const r = this.#rooms.get(roomId);
		if (!r?.numbers.has(screenId)) return false;
		r.shows.set(screenId, show);
		return true;
	}

	/** The screen a socket belongs to, or undefined. */
	screenOf(roomId: string, key: number): string | undefined {
		return this.#rooms.get(roomId)?.sockets.find((s) => s.key === key)?.screenId;
	}

	disconnect(roomId: string, key: number): void {
		const r = this.#rooms.get(roomId);
		if (!r) return;
		const gone = r.sockets.find((s) => s.key === key);
		r.sockets = r.sockets.filter((s) => s.key !== key);
		if (!gone) return;
		// A cookieless screen is its socket: nothing can bring it back, so its number goes with it.
		if (!gone.tvId) this.#drop(r, gone.screenId);
		else if (r.numbers.has(gone.screenId)) r.seen.set(gone.screenId, this.#now());
		if (gone.tvId && !r.sockets.some((s) => s.screenId === gone.screenId)) r.dropped.set(gone.screenId, this.#now());
	}

	/** The smallest number no remembered screen has, so numbers stay small however many screens come and go. */
	#lowestFree(r: Room): number {
		const taken = new Set(r.numbers.values());
		let n = 1;
		while (taken.has(n)) n++;
		return n;
	}

	#drop(r: Room, screenId: string): void {
		r.numbers.delete(screenId);
		r.names.delete(screenId);
		r.shows.delete(screenId);
		r.seen.delete(screenId);
		r.blocked.delete(screenId);
		r.reloads.delete(screenId);
		r.joined.delete(screenId);
		r.removed.delete(screenId);
		r.dropped.delete(screenId);
		r.syncing.delete(screenId);
	}

	/** The host-given name, or null (D-47 `TvScreenState.name`). */
	nameOf(roomId: string, screenId: string): string | null {
		return this.#rooms.get(roomId)?.names.get(screenId) ?? null;
	}

	/** A screen open now or remembered from tonight. */
	known(roomId: string, screenId: string): boolean {
		return this.#rooms.get(roomId)?.numbers.has(screenId) ?? false;
	}

	/** The screen's `tv:audio` report. True when it changed. */
	setAudioBlocked(roomId: string, screenId: string, blocked: boolean): boolean {
		const r = this.#room(roomId);
		if (r.blocked.has(screenId) === blocked) return false;
		if (blocked) r.blocked.add(screenId);
		else r.blocked.delete(screenId);
		return true;
	}

	audioBlocked(roomId: string, screenId: string): boolean {
		return this.#rooms.get(roomId)?.blocked.has(screenId) ?? false;
	}

	/** Keep one reload for a screen that is away; a second replaces the first. */
	queueReload(roomId: string, screenId: string, reload: TvReload): void {
		this.#room(roomId).reloads.set(screenId, reload);
	}

	/** The screen's queued reload, taken (so it is delivered once); null when there is none or it is too old. */
	takeReload(roomId: string, screenId: string): TvReload | null {
		const r = this.#rooms.get(roomId);
		const reload = r?.reloads.get(screenId);
		if (!r || !reload) return null;
		r.reloads.delete(screenId);
		return this.#now() - Date.parse(reload.at) <= PENDING_RELOAD_MS ? reload : null;
	}

	/** Forget closed screens unseen for `REMEMBER_MS`, and the oldest past `REMEMBER_MAX`. An open one is kept. */
	#prune(r: Room): void {
		const live = new Set(r.sockets.map((s) => s.screenId));
		const closed = [...r.seen].filter(([id]) => !live.has(id)).sort((a, b) => a[1] - b[1]);
		const cutoff = this.#now() - REMEMBER_MS;
		closed.forEach(([id, at], i) => {
			if (at < cutoff || closed.length - i > REMEMBER_MAX) this.#drop(r, id);
		});
	}

	/** A copy's own measure of its distance from the TV's clock. Ignored unless it is a finite number. */
	drift(roomId: string, key: number, ms: unknown): void {
		if (typeof ms !== 'number' || !Number.isFinite(ms)) return;
		const s = this.#rooms.get(roomId)?.sockets.find((x) => x.key === key);
		if (!s) return;
		s.driftMs = Math.round(Math.max(-DRIFT_MAX_MS, Math.min(DRIFT_MAX_MS, ms)));
		s.driftAt = this.#now();
	}

	/** False when the room has no such screen tonight. */
	rename(roomId: string, screenId: string, name: string): boolean {
		const r = this.#rooms.get(roomId);
		if (!r?.numbers.has(screenId)) return false;
		r.names.set(screenId, name);
		return true;
	}

	/** A removed screen loses its name and number; opened again, it arrives as a new screen. Not a ban. */
	forget(roomId: string, screenId: string): void {
		const r = this.#rooms.get(roomId);
		if (r) this.#drop(r, screenId);
	}

	/** D-41: taken out tonight. The row stays, naming who, and the screen stays out across reconnects. */
	markRemoved(roomId: string, screenId: string, by?: PersonRef): void {
		this.#room(roomId).removed.set(screenId, by);
	}

	isRemoved(roomId: string, screenId: string): boolean {
		return this.#rooms.get(roomId)?.removed.has(screenId) ?? false;
	}

	removedIds(roomId: string): string[] {
		return [...(this.#rooms.get(roomId)?.removed.keys() ?? [])];
	}

	removedBy(roomId: string, screenId: string): PersonRef | undefined {
		return this.#rooms.get(roomId)?.removed.get(screenId);
	}

	/** D-41 "Let it back in": false when the screen is not removed. */
	restore(roomId: string, screenId: string): boolean {
		return this.#rooms.get(roomId)?.removed.delete(screenId) ?? false;
	}

	/** D-41 resync: `syncing` until `until`, then the drift decides again. */
	startSync(roomId: string, screenId: string, until: number): void {
		this.#room(roomId).syncing.set(screenId, until);
	}

	/** D-41's `Screen` rows: every screen open or remembered tonight, removed ones included. The main TV first, then
	 *  by when each joined. `tvKey` is the seat's live socket; `seat` the screen holding the seat. */
	screens(roomId: string, tvKey: number | null, seat: string | null, replaced: number[] = []): Screen[] {
		const r = this.#rooms.get(roomId);
		if (!r) return [];
		const now = this.#now();
		const live = r.sockets.filter((s) => !replaced.includes(s.key));
		const rows: Screen[] = [];
		for (const id of r.numbers.keys()) {
			const sockets = live.filter((s) => s.screenId === id);
			const main = id === seat || sockets.some((s) => s.key === tvKey);
			const removed = r.removed.has(id);
			const dropped = r.dropped.get(id);
			const status: Screen['status'] = removed
				? 'removed'
				: sockets.length
					? 'ok'
					: dropped !== undefined && now - dropped < RECONNECTING_MS
						? 'reconnecting'
						: 'not-connected';
			const fresh = sockets.findLast((s) => s.driftAt !== undefined && now - s.driftAt < DRIFT_FRESH_MS);
			const drift = main || !fresh ? 0 : Math.abs(fresh.driftMs ?? 0);
			const syncing = (r.syncing.get(id) ?? 0) > now;
			const sync: Screen['sync'] = syncing ? 'syncing' : drift > BEHIND_MS ? 'behind' : 'ok';
			const by = r.removed.get(id);
			rows.push({
				id,
				name: r.names.get(id) ?? null,
				main,
				shows: r.shows.get(id) ?? 'all',
				sync,
				...(sync === 'behind' ? { behindSec: Math.round(drift / 100) / 10 } : {}),
				status,
				...(main && status === 'ok' && r.blocked.has(id) ? { soundOff: true as const } : {}),
				...(removed && by ? { removedBy: by } : {}),
				joinedAt: new Date(r.joined.get(id) ?? now).toISOString()
			});
		}
		return rows.sort((a, b) => Number(b.main) - Number(a.main) || a.joinedAt.localeCompare(b.joinedAt));
	}

	/** The screen's live sockets, oldest first. */
	socketsOf(roomId: string, screenId: string): number[] {
		return (this.#rooms.get(roomId)?.sockets ?? []).filter((s) => s.screenId === screenId).map((s) => s.key);
	}

	/** The TV first, then the others in the order they first opened. `tvKey` is the seat's live socket, if any, and
	 *  `roomTv` the room's TV (tv-seat.ts), the one screen that cannot be removed. `replaced`: old pages of a screen
	 *  that came back under a new cookie, not listed as copies of their own. */
	list(roomId: string, tvKey: number | null, roomTv: string | null, replaced: number[] = []): ScreenView[] {
		const r = this.#rooms.get(roomId);
		if (!r) return [];
		const now = this.#now();
		const views = new Map<string, ScreenView & { n: number }>();
		for (const s of r.sockets) {
			if (replaced.includes(s.key)) continue;
			const v = views.get(s.screenId) ?? {
				id: s.screenId,
				name: r.names.get(s.screenId) ?? `Screen ${r.numbers.get(s.screenId) ?? '?'}`,
				isTv: false,
				driftMs: null,
				isNew: !r.names.has(s.screenId),
				canBeTv: !!s.tvId,
				canRemove: s.screenId !== roomTv,
				show: r.shows.get(s.screenId) ?? 'all',
				n: r.numbers.get(s.screenId) ?? Infinity
			};
			if (s.key === tvKey) v.isTv = true;
			// The screen's newest socket speaks for it: the oldest opening counts for "new", the latest report for drift.
			v.isNew &&= now - s.openedAt < NEW_SCREEN_MS;
			if (s.driftAt !== undefined && now - s.driftAt < DRIFT_FRESH_MS) v.driftMs = s.driftMs ?? null;
			views.set(s.screenId, v);
		}
		return [...views.values()]
			.map((v) => ({ ...v, driftMs: v.isTv ? null : v.driftMs, isNew: v.isNew && !v.isTv }))
			.sort((a, b) => Number(b.isTv) - Number(a.isTv) || a.n - b.n)
			.map(({ n: _n, ...v }) => v);
	}
}

/** What server.ts, which owns the sockets and the seat, lets the Screens API do. */
export interface ScreensControl {
	list(): ScreenView[];
	/** Whether a song is current: a screen becomes the TV mid-song only when tapped (owner ruling, proposal 34). */
	midSong(): boolean;
	/** Whether the room's TV seat has a live socket (`TvChannel.connected`), for hub deps no socket built (#4137). */
	connected?(): boolean;
	/** D-37: whether the room's TV can change the key live; undefined until it says (`tv:caps`). */
	canKey?(): boolean | undefined;
	rename(screenId: string, name: string): boolean;
	/** 'is-tv': the room's TV. A screen standing in for it can be removed, and the seat waits for the TV again. `by` is
	 *  who took it out, which the screen is told (T-15). */
	remove(screenId: string, by?: PersonRef): 'ok' | 'unknown' | 'is-tv';
	/** D-41 "Let it back in", all night. */
	restore(screenId: string): 'ok' | 'unknown' | 'not-removed';
	/** The night's close: every screen taken out tonight is let back in (#4875). */
	restoreAll?(): void;
	/** D-41 Fix: `syncing` now, its scene and clock re-sent. 'down': its socket is not up. */
	resync(screenId: string): 'ok' | 'unknown' | 'down';
	/** D-41's rows: what `RoomView.screens` and the HTTP list carry. */
	screens(): Screen[];
	/** Tells that screen to reload its page (T-16): at once when it is open, else queued for its next connect (D-47). */
	reload(screenId: string, by: PersonRef): 'sent' | 'queued' | 'unknown';
	makeTv(screenId: string): 'ok' | 'unknown' | 'mid-song' | 'no-cookie';
	/** The room's TV's sound, as it last said (`tv:audio`); null until it has. */
	audio(): 'ok' | 'locked' | null;
	/** Ready for tonight's test sound on the room's TV only. 'mid-song': never over a singer. */
	chime(): 'ok' | 'no-tv' | 'mid-song';
	/** 'is-tv': the seat's screen, which always shows the whole stage. */
	setShow(screenId: string, show: TvShow): 'ok' | 'unknown' | 'is-tv';
}
