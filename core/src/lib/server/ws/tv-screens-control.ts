// The host's Screens page controls (D-41, D-47) over the TV channel's sockets: rename, remove and its delayed
// shut-out, restore, resync, reload, make the room's TV, and what each screen shows. See ws/tv.ts.

import type { ServerEvent } from '../../contract';
import type { PersonRef } from '../../contract/roles';
import type { ServerFrame } from '../../contract/socket';
import type { TvReload } from '../../contract/state';
import type { EncoreApp } from '../app';
import { clockFrame, serverNow } from '../realtime';
import type { ScreensControl, TvScreens } from '../rooms/tv-screens';
import type { SeatNotice, TvSeats } from '../rooms/tv-seat';
import type { Ws } from './socket-data';

/** D-41: a resync reads `syncing` this long, then the screen's drift decides again. */
const RESYNC_MS = 2_000;
/** #4611: each TV socket is pinged this often. The browser answers a ping itself, even from a hidden or busy page. */
export const TV_PING_MS = 2_000;

export const reloadFrame = (r: TvReload) =>
	JSON.stringify({ t: 'event', e: { kind: 'tv.reload', ...r } } satisfies ServerFrame);

/** What the controls read and call on the TV channel. The hooks the room channel sets later (`statusMayHaveMoved`,
 *  `tellShutOut`) are passed as calls, so each use reads the one set at that moment. */
export interface ScreensControlDeps {
	app: EncoreApp;
	tvSeats: TvSeats;
	tvScreens: TvScreens;
	tvSockets: Map<number, Ws>;
	/** When each TV socket was last heard from, a pong included (#4611). */
	heardAt: Map<number, number>;
	shutOutAfterMs: number;
	announceSeat(notices: SeatNotice[]): void;
	shutOut(ws: Ws, by?: PersonRef): void;
	letBackIn(ws: Ws): void;
	screensNow(): ReturnType<ScreensControl['screens']>;
	canKeyNow(): boolean | undefined;
	/** The seat's last `tv:audio`, kept with the socket it came from. */
	seatAudio(): { key: number; audio: 'ok' | 'locked' } | null;
	statusMayHaveMoved(): void;
	tellShutOut(ws: Ws): void;
}

export function createScreensControl(deps: ScreensControlDeps): ScreensControl {
	const { app, tvSeats, tvScreens, tvSockets, heardAt, shutOutAfterMs } = deps;
	const { announceSeat, shutOut, letBackIn, screensNow, canKeyNow, statusMayHaveMoved, tellShutOut } = deps;
	const state = app.state;
	/** Each removed screen's pending shut-out, by room and id: an Undo or a second removal drops it (#4535). */
	const shutOutTimers = new Map<string, ReturnType<typeof setTimeout>>();
	const dropShutOut = (key: string) => {
		clearTimeout(shutOutTimers.get(key));
		shutOutTimers.delete(key);
	};
	/** A change the phones' screens list may show. */
	function changed(ok: boolean): boolean {
		if (ok) statusMayHaveMoved();
		return ok;
	}
	return {
		audio: () => {
			const key = tvSeats.holderKey(app.activeRoomId);
			const seatAudio = deps.seatAudio();
			return seatAudio && seatAudio.key === key ? seatAudio.audio : null;
		},
		chime: () => {
			const key = tvSeats.holderKey(app.activeRoomId);
			const tv = key === null ? undefined : tvSockets.get(key);
			if (!tv) return 'no-tv';
			// Never over a singer: the test sound is for before the party, or between songs.
			if (state.playback.currentEntryId !== null) return 'mid-song';
			tv.send(JSON.stringify({ type: 'tv:chime' } satisfies ServerEvent));
			return 'ok';
		},
		list: () => {
			const r = app.activeRoomId;
			return tvScreens.list(r, tvSeats.holderKey(r), tvSeats.roomTv(r), tvSeats.replaced(r));
		},
		midSong: () => state.playback.currentEntryId !== null,
		connected: () => tvSeats.hasLiveHolder(app.activeRoomId),
		canKey: canKeyNow,
		rename: (id, name) => changed(tvScreens.rename(app.activeRoomId, id, name)),
		remove: (id, by) => {
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			// The room's TV only: a screen standing in for it can go (#1249), and the seat waits for the TV again.
			if (id === tvSeats.roomTv(room)) return 'is-tv';
			// D-41: the row stays, naming who, so "Taken out tonight" lists it, and a reconnect is shut out again.
			tvScreens.markRemoved(room, id, by);
			statusMayHaveMoved();
			// The screen itself is told once the toast's Undo has passed, so an Undo leaves it untouched, seat included
			// (the old /tv closes itself on that snapshot). A reconnect in the meantime is shut out at once (`open`).
			const key = `${room}\n${id}`;
			dropShutOut(key);
			const timer = setTimeout(() => {
				shutOutTimers.delete(key);
				if (!tvScreens.isRemoved(room, id)) return;
				// A screen standing in for the room's TV: the seat waits for that TV again before it closes.
				announceSeat(tvSeats.release(room, id));
				for (const k of tvScreens.socketsOf(room, id)) {
					const ws = tvSockets.get(k);
					if (ws && !ws.data.shutOut) shutOut(ws, tvScreens.removedBy(room, id));
				}
			}, shutOutAfterMs);
			timer.unref?.();
			shutOutTimers.set(key, timer);
			return 'ok';
		},
		restore: (id) => {
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			if (!tvScreens.restore(room, id)) return 'not-removed';
			dropShutOut(`${room}\n${id}`);
			// T-15 §1: a screen already shut out is let back in on the socket it has, with no reload. One restored inside
			// the Undo window was never told, so it has nothing to undo.
			for (const k of tvScreens.socketsOf(room, id)) {
				const ws = tvSockets.get(k);
				if (ws?.data.shutOut?.status === 'removed') letBackIn(ws);
			}
			statusMayHaveMoved();
			return 'ok';
		},
		restoreAll: () => {
			for (const id of tvScreens.removedIds(app.activeRoomId)) app.screens?.restore(id);
		},
		resync: (id) => {
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			const keys = tvScreens.socketsOf(room, id);
			if (!keys.length || tvScreens.isRemoved(room, id)) return 'down';
			const row = tvScreens.screens(room, null, null).find((s) => s.id === id);
			if (row?.sync === 'syncing') return 'ok';
			tvScreens.startSync(room, id, app.now() + RESYNC_MS);
			// Its scene again, whole (one snapshot, as a shut-out screen gets), and the clock to seek to; it settles to ok
			// or behind on its next drift report. shortcut: the position is the seat's last report, not extrapolated.
			const { positionSec, currentEntryId } = state.playback;
			const tick = { status: 'playing', positionSec, entryId: currentEntryId ?? undefined };
			const clock = clockFrame(tick, state.playback, serverNow());
			for (const k of keys) {
				const ws = tvSockets.get(k);
				if (!ws) continue;
				tellShutOut(ws);
				if (clock) ws.send(JSON.stringify(clock));
			}
			statusMayHaveMoved();
			setTimeout(() => statusMayHaveMoved(), RESYNC_MS + 50).unref?.();
			return 'ok';
		},
		screens: () => screensNow(),
		reload: (id, by) => {
			const room = app.activeRoomId;
			const reload: TvReload = { id: crypto.randomUUID(), at: new Date(app.now()).toISOString(), by };
			const keys = tvScreens.socketsOf(room, id);
			for (const k of keys) tvSockets.get(k)?.send(reloadFrame(reload));
			// A socket silent past one ping may already be dead, though not yet dropped (T-16 shows before `TV_SILENT_MS`):
			// the reload is queued for its next connect too, and the page skips one it already did (#5268).
			const live = keys.some((k) => app.now() - (heardAt.get(k) ?? 0) < TV_PING_MS * 1.5);
			if (live) return 'sent';
			// D-47: a screen away tonight gets it when it next connects; one never seen is unknown.
			if (!keys.length && !tvScreens.known(room, id)) return 'unknown';
			tvScreens.queueReload(room, id, reload);
			return 'queued';
		},
		makeTv: (id) => {
			const keys = tvScreens.socketsOf(app.activeRoomId, id);
			const key = keys.findLast((k) => tvSockets.get(k)?.data.tvId);
			if (!keys.length) return 'unknown';
			if (key === undefined) return 'no-cookie';
			if (app.screens!.midSong()) return 'mid-song';
			// The Screens page is host only, so this is the host's choice: the screen becomes the room's TV.
			announceSeat(tvSeats.claim(app.activeRoomId, key, true));
			return 'ok';
		},
		setShow: (id, show) => {
			const room = app.activeRoomId;
			if (!tvScreens.known(room, id)) return 'unknown';
			if (tvScreens.socketsOf(room, id).includes(tvSeats.holderKey(room) ?? -1)) return 'is-tv';
			tvScreens.setShow(room, id, show);
			statusMayHaveMoved();
			return 'ok';
		}
	};
}
