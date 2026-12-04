// shortcut: old-UI shim for D-01, deleted by the switch PRs (ENC-YOU-090/ENC-ROOM-090 phone, ENC-TVC-090 TV); phase 9
// deletes the file. The D-01 envelope in, today's events out: the old stores read a snapshot's or delta's `legacy`
// field (DL-BLD-38), and this is the only reader of it. It holds the socket's epoch and rev to spot a gap.
// See docs/SERVER.md#the-socket-protocol.

// Relative, not `$lib`: the server loads this file at runtime for the slot shim below.
import {
	PALETTE_STOPS,
	nearestPaletteStop,
	paletteStopAt,
	type Check,
	type ProcessSettings,
	type ProfilePatch,
	type ReactionKind,
	type ServerEvent,
	type Slot
} from '../contract';
import { en } from '../copy/en';
import { singerSlots as SINGER_SLOTS } from '../design/tokens';
import type { ClientFrame, ServerFrame } from '$lib/contract/socket';
import type { LegacyFrame } from './legacy-frame';
import type { YourSong } from '$lib/your-songs';
import type { JoinPreview, JoinRequest, JoinResult } from '$lib/contract/join';
import type { RoomPreview } from '$lib/phrasing/room-presence-sentence';

export interface Unwrapped {
	events: ServerEvent[];
	/** A frame to send back: `resync` when a delta skipped past us. */
	reply?: ClientFrame;
}

export class LegacyAdapter {
	#epoch: string | undefined;
	#rev = 0;
	/** A gap was seen and a snapshot asked for: deltas wait for it. */
	#waiting = false;
	/** Hello sent, its `hb` answer not yet heard. A delta that reaches a new socket before the hello is handled (its
	 *  own presence edge) is covered by the hello's replay or snapshot, so a gap then is no reason to resync. */
	#greeting = false;

	/** The connection's first frame. No epoch even on a reconnect, so the answer is a snapshot: the old stores rebuild
	 *  on a reconnect's `queue:sync` (it resends their offline ops and is a fresh baseline). Replay is PartyClient's
	 *  (ENC-ST-004). */
	hello(): ClientFrame {
		this.#waiting = false;
		this.#greeting = true;
		return { t: 'hello' };
	}

	read(frame: unknown): Unwrapped {
		if (frame === null || typeof frame !== 'object') return { events: [] };
		if (!('t' in frame)) return { events: [frame as ServerEvent] };
		const f = frame as ServerFrame | LegacyFrame;
		if (f.t === 'snapshot') {
			this.#epoch = f.epoch;
			this.#rev = f.rev;
			this.#waiting = false;
			return { events: 'legacy' in f ? (f.legacy ?? []) : [] };
		}
		if (f.t === 'hb') this.#greeting = false;
		if (f.t !== 'delta') return { events: [] };
		// Before the first snapshot there is nothing to apply a delta to; the snapshot covers it.
		if (this.#epoch === undefined || this.#waiting) return { events: [] };
		if (f.epoch !== this.#epoch) return this.#gap();
		if (f.rev <= this.#rev) return { events: [] };
		if (f.from > this.#rev + 1) return this.#gap();
		this.#rev = f.rev;
		return { events: 'legacy' in f ? (f.legacy ?? []) : [] };
	}

	#gap(): Unwrapped {
		if (this.#greeting) return { events: [] };
		this.#waiting = true;
		return { events: [], reply: { t: 'resync' } };
	}
}

// shim: legacy-adapter. Singers have a slot 1-10 now (D-27); the old screens draw a hex from the 48-hue wheel.
// Slot N reads as the wheel stop at N/10 of the way round, and a hex the old ring picked maps back to the nearest
// slot, so slot -> colour -> slot round-trips. Deleted with the wheel by the switch PRs.
const SLOT_STEP = PALETTE_STOPS.length / SINGER_SLOTS;

export function legacySlotColor(slot: Slot): string {
	return paletteStopAt((slot - 1) * SLOT_STEP).fill;
}

export function slotOfLegacyColor(hex: string): Slot {
	const index = PALETTE_STOPS.indexOf(nearestPaletteStop(hex));
	return ((Math.round(index / SLOT_STEP) % SINGER_SLOTS) + 1) as Slot;
}

// shim: legacy-adapter — the old phone's cheer as D-06's `react` cmd (its `room:react` frame is gone). The Room
// switch PR sends it from PartyClient instead.
export function legacyReact(turnId: string, kind: ReactionKind): ClientFrame {
	return { t: 'cmd', opId: crypto.randomUUID(), op: { op: 'react', turnId, kind } };
}

interface NightTurn {
	mediaId: string;
	title: string | null;
	artist: string | null;
	endedAt: number;
	end: string;
	keyShift: number;
	guideLevel: number | null;
}

/** shim: legacy-adapter — D-08 (ENC-API-040, DL-BLD-53) deleted /api/me/songs and saves: the old Your songs list's
 *  sung half, rebuilt from your nights; no saves until the G-12..G-17 switch PRs. Most sung first, then most recent. */
export async function legacyYourSongs(): Promise<YourSong[] | null> {
	const list = await fetch('/api/me/nights');
	if (!list.ok) return null;
	const { nights } = (await list.json()) as { nights: { id: string }[] };
	const turns = (
		await Promise.all(
			nights.map(async (n) => {
				const r = await fetch(`/api/me/nights/${encodeURIComponent(n.id)}`);
				return r.ok ? ((await r.json()) as { turns: NightTurn[] }).turns : [];
			})
		)
	)
		.flat()
		.sort((a, b) => a.endedAt - b.endedAt);
	const songs = new Map<string, YourSong>();
	for (const t of turns) {
		const s = songs.get(t.mediaId) ?? {
			mediaId: t.mediaId,
			title: t.title ?? '',
			artist: t.artist,
			sung: 0,
			lastSungAt: null,
			keyShift: null,
			guideLevel: null,
			saved: null,
			media: null
		};
		s.sung++;
		s.lastSungAt = t.endedAt;
		if (t.end === 'finished') {
			s.keyShift = t.keyShift;
			s.guideLevel = t.guideLevel;
		}
		songs.set(t.mediaId, s);
	}
	return [...songs.values()].sort((a, b) => b.sung - a.sung || (b.lastSungAt ?? 0) - (a.lastSungAt ?? 0));
}

// shim: legacy-adapter — D-15 moved the model settings into the model profile. The old Server page reads them as
// `processSettingsOf(settings.profile)` and writes today's flat names through this, onto `PUT /api/admin/profile`.
// The A-09 switch PR deletes it.
export function legacyProfilePatch(body: Partial<ProcessSettings>): ProfilePatch {
	const stems: NonNullable<ProfilePatch['stems']> = {};
	const align: NonNullable<ProfilePatch['align']> = {};
	if (body.defaultEngine !== undefined) stems.engine = body.defaultEngine;
	if (body.defaultModel !== undefined) stems.model = body.defaultModel;
	if (body.enqueueUpgrade !== undefined) stems.autoUpgrade = body.enqueueUpgrade;
	if (body.upgradeEngine !== undefined) stems.upgradeEngine = body.upgradeEngine;
	if (body.upgradeModel !== undefined) stems.upgradeModel = body.upgradeModel;
	if (body.asrModel !== undefined) align.asrModel = body.asrModel;
	if (body.syncMode !== undefined) align.mode = body.syncMode === 'forced' ? 'word' : 'line';
	return {
		...(Object.keys(stems).length ? { stems } : {}),
		...(Object.keys(align).length ? { align } : {}),
		...(body.defaultFetcher !== undefined ? { fetch: { source: body.defaultFetcher } } : {})
	};
}

// shim: legacy-adapter — D-13 (ENC-API-050) replaced /api/host/ready* with /api/room/checks*. The old Ready for
// tonight page keeps its rows, now one per check (the phone's six, never `screens`), until H-04's switch PR.
export type LegacyReadyState = 'green' | 'amber' | 'red' | 'wait';
export interface LegacyReadyRow {
	id: Check['id'];
	label: string;
	state: LegacyReadyState;
	status: string;
	fix?: string;
	/** Never set: D-13 has no advice-only state; the page's badge branch stays until its switch PR. */
	badge?: string;
	detail?: string;
	action?: 'tv-link' | 'test-sound' | 'heard' | 'library';
}
/** A check asked again has answered by then. */
export const LEGACY_READY_TIMEOUT_MS = 2_000;

const LEGACY_STATE: Record<Check['state'], LegacyReadyState> = {
	ready: 'green',
	'not-ready': 'red',
	'needs-you': 'amber',
	checking: 'wait'
};
const LEGACY_ACTION: Partial<Record<NonNullable<Check['fix']>['action'], LegacyReadyRow['action']>> = {
	'tv.pair': 'tv-link',
	'sound.test': 'test-sound',
	'sound.heard': 'heard'
};

export function legacyReadyRows(checks: Check[]): LegacyReadyRow[] {
	return checks
		.filter((c) => c.id !== 'screens')
		.map((c) => {
			const action = c.id === 'space' && c.state !== 'ready' ? 'library' : c.fix && LEGACY_ACTION[c.fix.action];
			return {
				id: c.id,
				label: en.room.check[c.id as Exclude<Check['id'], 'screens'>].name,
				state: LEGACY_STATE[c.state],
				status: c.line,
				// The heard answer is its own button, so it is not also a fix line.
				...(c.fix && c.state !== 'ready' && action !== 'heard' && { fix: c.fix.label }),
				...(c.details && { detail: c.details }),
				...(action && { action })
			};
		});
}

export async function legacyReadyRead(): Promise<LegacyReadyRow[] | null> {
	const r = await fetch('/api/room/checks').catch(() => null);
	if (!r?.ok) return null;
	return legacyReadyRows(((await r.json()) as { data: Check[] }).data);
}

/** The old page's Check again: the karaoke maker looks again; every other check rebuilds from live state. */
export async function legacyRecheck(): Promise<void> {
	await fetch('/api/room/checks/make/recheck', { method: 'POST' }).catch(() => null);
}

export async function legacyChime(): Promise<'ok' | 'mid-song' | 'no-tv' | 'failed'> {
	const r = await fetch('/api/room/checks/sound/test', { method: 'POST' }).catch(() => null);
	if (r?.ok) return 'ok';
	return r?.status === 409 ? 'no-tv' : r?.status === 429 ? 'mid-song' : 'failed';
}

export async function legacyHeard(): Promise<void> {
	await fetch('/api/room/checks/sound/heard', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ heard: true })
	}).catch(() => null);
}

// shim: legacy-adapter — D-33 (ENC-API-133) replaced /api/room-preview and the old `POST /api/join` body. The old join
// screen (JoinLanding) reads the preview and joins through these two; the G-01..G-04 switch PR deletes them.

/** The old screens' sentence for each D-33 refusal, which JoinLanding shows verbatim. */
const LEGACY_JOIN_ERRORS: Record<string, string> = {
	bad_request: "That code or name didn't work. Check it and try again.",
	not_found: 'No room is using that code.',
	code_expired: 'That code has changed. Scan the TV again, or type the code it shows now.',
	room_ended: 'This party has ended.',
	duplicate: 'That name is taken — try another.',
	room_full: 'This party is full.',
	not_joined: "This phone isn't kept any more. Join with your name.",
	rate_limited: 'Too many tries. Wait a minute.',
	starting: 'Encore is starting. Try again in a moment.'
};
const legacyJoinError = (code: unknown) =>
	LEGACY_JOIN_ERRORS[typeof code === 'string' ? code : ''] ?? "Couldn't join. Try again.";

/** `GET /api/join/{code}` as the old preview: counts, names, colours and the kept phone's welcome. */
export async function legacyRoomPreview(
	code: string
): Promise<{ ok: true; preview: RoomPreview } | { ok: false; error: string }> {
	const res = await fetch(`/api/join/${encodeURIComponent(code)}`);
	const body = (await res.json().catch(() => null)) as { data?: JoinPreview; code?: string } | null;
	const p = res.ok ? body?.data : undefined;
	if (!p) return { ok: false, error: legacyJoinError(body?.code) };
	// The old ring's pips: one colour per held slot, which is all D-33 says about who holds what.
	const colors = (Object.keys(p.taken).map(Number) as Slot[]).map(legacySlotColor);
	return {
		ok: true,
		preview: {
			code,
			presentCount: p.names.length,
			names: p.names,
			colors,
			taken: p.taken,
			suggestedSlot: p.suggestedSlot,
			awayCount: Math.max(0, p.names.length - p.here - (p.you ? 1 : 0)),
			returning: p.you ? { displayName: p.you.name, slot: p.you.slot, color: legacySlotColor(p.you.slot) } : null
		}
	};
}

/** `POST /api/join` from the old screen. A kept phone joins as `returning` (its cookies prove it); renaming a kept phone
 *  whose name someone holds is a first-time join under the new name, since D-33 never takes a name on a return. */
export async function legacyJoin(args: {
	code: string;
	opId: string;
	returning: boolean;
	name: string;
	slot: Slot;
}): Promise<{ ok: true; singerId: string } | { ok: false; status: number; error: string }> {
	const request: JoinRequest = args.returning
		? { code: args.code, opId: args.opId, returning: true }
		: { code: args.code, opId: args.opId, name: args.name, slot: args.slot };
	const res = await fetch('/api/join', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(request)
	});
	const body = (await res.json().catch(() => null)) as { data?: JoinResult; code?: string } | null;
	if (res.ok && body?.data) return { ok: true, singerId: body.data.me.singerId };
	return { ok: false, status: res.status, error: legacyJoinError(body?.code) };
}
