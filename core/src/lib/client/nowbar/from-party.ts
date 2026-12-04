// G-18 §4, §7: what the Now bar reads off the party store, as pure functions so each rule is tested once. The bar
// itself reads no store field; `PartyNowBar` hands these to it.
import { t } from '$lib/copy';
import type { HostState, RoomView } from '$lib/contract';
import type { MyStatus, NowView, PersonView, SongView } from '$lib/party/types';
import type { Now } from '$lib/contract';

/** The song on stage with its people and song resolved; null when nothing is on or a row hasn't arrived yet. */
export function nowViewOf(
	now: Now | null,
	view: { person(id: string): PersonView | null; song(id: string): SongView | null }
): NowView | null {
	if (!now) return null;
	const singer = view.person(now.singer.singerId);
	const song = view.song(now.songId);
	const partner = now.partner ? view.person(now.partner.singerId) : null;
	if (!singer || !song || (now.partner && !partner)) return null;
	const pausedBy = now.pausedBy ? (view.person(now.pausedBy.singerId) ?? undefined) : undefined;
	return {
		turnId: now.turnId,
		singer,
		partner,
		song,
		state: now.state,
		startedAt: now.startedAt,
		positionSec: now.positionSec,
		positionAt: now.positionAt,
		durationSec: now.durationSec,
		...(pausedBy ? { pausedBy } : {}),
		keyShift: now.keyShift,
		guideLevel: now.guideLevel,
		...(now.beat ? { beat: now.beat } : {}),
		lyricsUrl: now.lyricsUrl,
		canKey: now.canKey
	};
}

/** Setup checks still to fix before the party starts ("Setup: 2 to fix"). */
export const toFixOf = (room: Pick<RoomView, 'checks'> | null): number =>
	room?.checks.filter((c) => c.state === 'not-ready' || c.state === 'needs-you').length ?? 0;

/** Seconds into the song now, for the progress line: frozen while paused, anchored on the server's `positionAt`. */
export function elapsedOf(now: Pick<Now, 'state' | 'positionSec' | 'positionAt'> | null, nowMs: number): number {
	if (!now) return 0;
	if (now.state === 'paused') return now.positionSec;
	return now.positionSec + Math.max(0, nowMs - Date.parse(now.positionAt)) / 1000;
}

export interface Dot {
	/** What is new, once per party: the seen list stores this. */
	key: string;
	/** The handle's "New: …" (`nowbar.dot.*`). */
	reason: string;
}

/**
 * The handle's dot (G-18 §5 "Something new"): a host's locks while someone else holds the host, else setup checks
 * to fix when nobody else does. None while you sing (R4A-21). shortcut: "moved up 2 places" and a duet invite join
 * when the line's deltas say so (G-20, G-23).
 */
export function dotOf(p: {
	meId: string | null;
	host: HostState | null;
	hostName: string;
	toFix: number;
	started: boolean;
	singing: boolean;
	nowMs: number;
}): Dot | null {
	if (p.singing || !p.meId) return null;
	const h = p.host;
	const other = !!h && h.by.singerId !== p.meId;
	const lapsed = !!h?.away && p.nowMs >= Date.parse(h.away.opensAt);
	if (other && !lapsed && (h.all || h.locks.length > 0)) {
		const n = h.locks.length;
		return {
			key: `lock:${h.by.singerId}:${h.all ? 'all' : [...h.locks].sort().join(',')}`,
			reason: t.nowbar.dot.lock(p.hostName, n, h.all)
		};
	}
	if (!other && !p.started && p.toFix > 0) return { key: `setup:${p.toFix}`, reason: t.nowbar.dot.setup(p.toFix) };
	return null;
}

/** C-DRW-01: where opening lands. The host opens at the song card (Pause and Skip in two taps); in the line, the
 *  line; else the song. */
export const opensAt = (me: MyStatus, isHost: boolean): 'song' | 'line' =>
	isHost ? 'song' : me.kind === 'in-line' || me.kind === 'next' ? 'line' : 'song';
