// shortcut: old-UI shims, deleted by the switch PRs (ENC-YOU-090/ENC-ROOM-090 phone, ENC-TVC-090 TV); phase 9
// deletes the file. The socket's D-01 reader is legacy-socket.ts, apart so /tv never loads these phone shims.

// Relative, not `$lib`: the server loads this file at runtime for the slot shim below.
import {
	PALETTE_STOPS,
	nearestPaletteStop,
	paletteStopAt,
	type Check,
	type MePatch,
	type MeView,
	type PlayerCommand,
	type ProcessSettings,
	type ProfilePatch,
	type ReactionKind,
	type ServerEvent,
	type Slot,
	type TargetedCommand,
	type TvShow
} from '../contract';
import type { PlaybackOp } from '../contract/ops';
import { en } from '../copy/en';
import { singerSlots as SINGER_SLOTS } from '../design/tokens';
import type { ClientFrame } from '$lib/contract/socket';
import type { YourSong } from '$lib/your-songs';
import type { JoinPreview, JoinRequest, JoinResult } from '$lib/contract/join';
import type { RoomPreview } from '$lib/phrasing/room-presence-sentence';
import type { ApiOk } from '../contract/errors';
import type { Screen } from '../contract/screens';
import type { ScreenRow } from '../screens';
import type { MeNights, NightRecap, TonightRecap } from '../contract/nights';
import type { LeaveCost } from '$lib/phrasing/leave-cost-sentence';
import type { LegacyEntry } from './legacy-entry';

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

// shim: legacy-adapter — the old You page's rename as D-34's `PATCH /api/me` body, and its one refusal line back
// from the ApiError (a taken name, or the generic one). Deleted by ENC-YOU-090.
export function legacyMePatch(displayName: string, color: string): MePatch {
	return { name: displayName, slot: slotOfLegacyColor(color) };
}
export function legacyMeRefusal(body: unknown): string {
	return (body as { code?: unknown } | null)?.code === 'duplicate'
		? 'That name is taken — try another.'
		: 'Could not save that';
}

// shim: legacy-adapter — the old account sheet's error line when the answer is D-34's envelope (log-in), which carries a
// code and no sentence. Deleted by ENC-YOU-090 and the G-04 switch.
export function legacyAccountError(status: number, answer: unknown): string {
	const said = (answer as { error?: unknown } | null)?.error;
	if (typeof said === 'string') return said;
	if (status === 401) return 'Wrong username or password.';
	if (status === 429) return 'Too many tries. Wait a minute.';
	return 'Something went wrong — try again.';
}

// shim: legacy-adapter — the old You page's Keep me / Delete me / sign out others on D-34's `/api/me/keep*` paths,
// read back as its `{ kept, canKeep, otherPhones }`. Keep is offered at any time now. Deleted by ENC-YOU-090.
export const LEGACY_KEEP_PATHS = { keep: '/api/me/keep', others: '/api/me/sessions/others' } as const;
export function legacyKeepState(
	body: unknown,
	optimistic: { kept: boolean; canKeep: boolean; otherPhones: number }
): { kept: boolean; canKeep: boolean; otherPhones: number } {
	const me = (body as Partial<ApiOk<MeView>> | null)?.data;
	if (!me || typeof me.kept !== 'boolean') return optimistic;
	// The page's own `canKeep` wins: after Delete me it is not offered again on that page (they just said no).
	return { kept: me.kept, canKeep: optimistic.canKeep && !me.kept, otherPhones: optimistic.otherPhones };
}

// The failed-turn shim lives in legacy-entry.ts, so /tv can read it without this file.
export { legacyCanRetry, legacyEntries, legacyEntry, type LegacyEntry } from './legacy-entry';

// shim: legacy-adapter — the old phone's cheer as D-06's `react` cmd (its `room:react` frame is gone). The Room
// switch PR sends it from PartyClient instead.
export function legacyReact(turnId: string, kind: ReactionKind): ClientFrame {
	return { t: 'cmd', opId: crypto.randomUUID(), op: { op: 'react', turnId, kind } };
}

// shim: legacy-adapter — the old phone's transport as D-05's playback ops (its `player:command` frame is gone), and
// the op's reject back as the old `player:stale` / `player:locked` it toasts. `background` has no op and sends nothing.
// The Room switch PR sends the ops from PartyClient instead.
function playbackOpOf(c: PlayerCommand): PlaybackOp | null {
	switch (c.cmd) {
		case 'play':
			return { op: 'play.resume' };
		case 'pause':
			return { op: 'play.pause' };
		case 'restart':
			return { op: 'play.restart' };
		case 'skip':
			return { op: 'play.skip', turnId: c.entryId };
		case 'seek':
			return { op: 'play.seek', turnId: c.entryId, toSec: Math.max(0, c.positionSec) };
		case 'key':
			return { op: 'play.key', turnId: c.entryId, keyShift: c.semitones };
		case 'guide':
			return { op: 'play.guide', turnId: c.entryId, level: c.level };
		case 'background':
			return null;
	}
}

export function legacyPlayback(c: PlayerCommand): ClientFrame | null {
	const op = playbackOpOf(c);
	return op ? { t: 'cmd', opId: crypto.randomUUID(), op } : null;
}

const TARGETED = new Set<string>(['skip', 'restart', 'seek', 'key', 'guide']);
const isTargeted = (cmd: PlayerCommand['cmd']): cmd is TargetedCommand['cmd'] => TARGETED.has(cmd);

export function legacyPlaybackRefusal(cmd: PlayerCommand['cmd'], code: string): ServerEvent | null {
	if (code === 'locked') return { type: 'player:locked', cmd };
	if (!isTargeted(cmd)) return null;
	if (code === 'stale') return { type: 'player:stale', cmd };
	if (code === 'not_yours') return { type: 'player:stale', cmd, singerOnly: true };
	return null;
}

// shim: legacy-adapter — the old Screens page reads D-41's `Screen[]` as its old rows: the screens open now, less those
// taken out tonight. `prev` is what it last had (the server's own rows on the first paint), for what a `Screen` lacks:
// the "Screen N" name, whether it is new, and whether it can hold the seat.
export function legacyScreenRows(screens: readonly Screen[], prev: readonly ScreenRow[]): ScreenRow[] {
	return screens
		.filter((s) => s.status === 'ok')
		.map((s) => {
			const was = prev.find((p) => p.id === s.id);
			return {
				id: s.id,
				name: s.name ?? was?.name ?? 'Screen',
				isTv: s.main,
				driftMs: s.main ? null : s.sync === 'behind' ? -(s.behindSec ?? 0) * 1000 : (was?.driftMs ?? null),
				isNew: was?.isNew ?? false,
				canBeTv: was?.canBeTv ?? !/^s\d+$/.test(s.id),
				// A stand-in holding the seat can go; only the room's own TV cannot (#1249).
				canRemove: was?.canRemove ?? !s.main,
				show: s.shows
			};
		});
}

// shim: legacy-adapter — D-39: nothing plays before Start the party, and the old phone has no Start (H-03). A joined
// old phone starts it as it connects, so a room plays as soon as it has a song, as it always has. A second start is
// `409 stale`, and nothing is waited on. H-03's switch PR deletes it.
export function legacyStartParty(): void {
	const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' };
	void fetch('/api/room/start', init).catch(() => {});
}

// shim: legacy-adapter — the old Screens page's actions as D-28's `/api/room/screens/{id}…` routes (its
// `POST /api/screens { action }` is gone). The Room switch PR calls them from the new page instead.
export type LegacyScreenAction = 'rename' | 'remove' | 'undo-remove' | 'tv' | 'show';
export function legacyScreenRequest(
	action: LegacyScreenAction,
	id: string,
	name?: string,
	show?: TvShow
): { url: string; init: RequestInit } {
	const at = `/api/room/screens/${encodeURIComponent(id)}`;
	const json = (method: string, body?: unknown) => ({
		method,
		headers: { 'content-type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	switch (action) {
		case 'rename':
			return { url: at, init: json('PATCH', { name }) };
		case 'show':
			return { url: at, init: json('PATCH', { shows: show }) };
		case 'remove':
			return { url: at, init: json('DELETE') };
		case 'undo-remove':
			return { url: `${at}/restore`, init: json('POST', {}) };
		case 'tv':
			return { url: `${at}/make-tv`, init: json('POST', {}) };
	}
}

const dataOf = async <T>(r: Response): Promise<T> => ((await r.json()) as ApiOk<T>).data;

/** shim: legacy-adapter — D-08 (ENC-API-040, DL-BLD-53) deleted /api/me/songs and saves, and D-35 (ENC-API-135) the
 *  turn-by-turn nights: the old Your songs list's sung half, from tonight's songs and your ended nights' (titles and
 *  counts; the key and guide come from the page load's `prefs`, not the wire). No saves until the G-12..G-17 switch
 *  PRs. Most sung, then most recent. */
export async function legacyYourSongs(
	prefs: Record<string, { keyShift: number; guideLevel: number | null }> = {}
): Promise<YourSong[] | null> {
	const [list, tonight] = await Promise.all([fetch('/api/me/nights'), fetch('/api/me/nights/tonight')]);
	if (!list.ok) return null;
	const { nights } = await dataOf<MeNights>(list);
	const past = await Promise.all(
		nights.map(async (n) => {
			const r = await fetch(`/api/me/nights/${encodeURIComponent(n.id)}`);
			return r.ok ? (await dataOf<NightRecap>(r)).songs : [];
		})
	);
	const now = tonight.ok ? (await dataOf<TonightRecap>(tonight)).mine.map((m) => m.song) : [];
	// Newest first, so the map's order is most recent first and the stable sort keeps it among equal counts.
	const newestFirst = [...now.reverse(), ...past.flatMap((songs) => [...songs].reverse())];
	const songs = new Map<string, YourSong>();
	for (const t of newestFirst) {
		const s = songs.get(t.id) ?? {
			mediaId: t.id,
			title: t.title,
			artist: t.artist || null,
			sung: 0,
			lastSungAt: null,
			keyShift: prefs[t.id]?.keyShift ?? null,
			guideLevel: prefs[t.id]?.guideLevel ?? null,
			saved: null,
			media: null
		};
		s.sung++;
		songs.set(t.id, s);
	}
	return [...songs.values()].sort((a, b) => b.sung - a.sung);
}

// shim: legacy-adapter — D-35 (ENC-API-135) replaced /api/leave, DELETE /api/account/session and PATCH / DELETE
// /api/me/nights. The old You page (settings/you) reaches the new endpoints through these; G-29/G-37's switch PRs
// delete them.

/** GET /api/leave's cost preview is gone: the same count (`removableOnLeave`) from the line this phone already holds.
 *  Unknown (null, never a confident zero) until the socket's first line has landed (`synced`). */
export function legacyLeaveCost(
	entries: readonly LegacyEntry[],
	singerId: string | undefined,
	synced: boolean
): LeaveCost | null {
	if (!singerId || !synced) return null;
	const mine = entries.filter((e) => e.singerId === singerId && e.status !== 'done');
	return {
		queuedCount: mine.filter((e) => e.status !== 'playing').length,
		hasPlaying: mine.some((e) => e.status === 'playing')
	};
}

export const legacyLeave = () => fetch('/api/room/leave', { method: 'POST' });
export const legacyLogOut = () => fetch('/api/me/session', { method: 'DELETE' });
export const legacyDeleteHistory = () => fetch('/api/me/history', { method: 'DELETE' });

/** "Don't keep my nights" as D-35's Keep my nights: the value stored, as the old `recording`, or null when refused. */
export async function legacySetRecording(recording: boolean): Promise<boolean | null> {
	const res = await fetch('/api/me/nights/keep', {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ keep: recording })
	});
	return res.ok ? (await dataOf<{ keep: boolean }>(res)).keep : null;
}

/** The old page's "count my year in this phone's zone": D-35's list carries no year, so this only tells core the
 *  zone (`encore_tz`); the page reloads its own data to read the year in it. */
export async function legacyPhoneZone(tz: string): Promise<boolean> {
	const res = await fetch(`/api/me/nights?tz=${encodeURIComponent(tz)}`);
	return res.ok;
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

// shim: legacy-adapter — D-17 (ENC-API-055) replaced POST /api/host/tonight with POST /api/room/night/show. The old
// queue page's Show the night sends it here and gets its old message back (null when sent); T-11's switch PR deletes it.
export async function legacyShowNight(): Promise<string | null> {
	const r = await fetch('/api/room/night/show', { method: 'POST' });
	if (r.ok) return null;
	const body = (await r.json().catch(() => null)) as { code?: string; detail?: { reason?: string } } | null;
	if (body?.detail?.reason === 'busy') return 'Show the night once the queue is empty';
	return body?.code === 'not_found' ? 'No songs tonight yet' : "Couldn't show the night";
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
