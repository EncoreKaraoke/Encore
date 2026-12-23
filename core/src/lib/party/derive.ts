// The party.js derivations as pure functions the server and every client share (01 §4.1, AR-07, AR-12).
// Relative imports only: the server loads this file too (00 §6.3).
import type {
	MyPerformanceTonight,
	MyStatus,
	Now,
	PersonId,
	PersonRef,
	ReactionBurst,
	RecapTotals,
	Song,
	SongId,
	SongState,
	Turn,
	TurnId
} from './types';
import { playheadSec } from '../playhead';

/** One song sung tonight, oldest first, with its song inline. Only turns that count as sung (DL-BLD-59) go in. */
export type SungEntry = Pick<NonNullable<RecapTotals['loud']>, 'turnId' | 'songId' | 'song' | 'singer' | 'cheers'> & {
	partner?: PersonRef | null;
};

const NOBODY: ReadonlySet<PersonId> = new Set();

/** Cheers are counted in people: never more than the people here minus the song's singers. */
export function cap(entry: { cheers?: number; partner?: PersonRef | null }, here: number): number {
	const free = here - (entry.partner ? 2 : 1);
	return Math.max(0, Math.min(entry.cheers ?? 0, free));
}

const singersOf = (e: SungEntry): PersonId[] => [e.singer.singerId, ...(e.partner ? [e.partner.singerId] : [])];

/**
 * The recap totals over the songs sung so far. `firstsOf` gets everyone who sang, in the order they first
 * sang, and returns those on their first night, in the order to show them. `hidden` are the people who opted out
 * (OD-12): counted in every total and in `privateCount`, never named, so a song with one of them on it is never
 * `loud` (the loudest song naming nobody hidden is) nor a duet.
 */
export function recapOf(
	sung: readonly SungEntry[],
	here: number,
	firstsOf: (singerIds: PersonId[]) => PersonId[],
	hidden: ReadonlySet<PersonId> = NOBODY
): RecapTotals {
	const singers = [...new Set(sung.flatMap(singersOf))];
	const named = sung.filter((e) => !singersOf(e).some((id) => hidden.has(id)));
	// #5276: a song nobody cheered is no one's Loudest.
	const loud = named.reduce<SungEntry | null>((b, e) => (e.cheers > (b?.cheers ?? 0) ? e : b), null);
	return {
		songs: sung.length,
		singers: singers.length,
		people: here,
		cheers: sung.reduce((t, e) => t + e.cheers, 0),
		loud: loud && {
			turnId: loud.turnId,
			songId: loud.songId,
			song: loud.song,
			singer: loud.singer,
			...(loud.partner ? { partner: loud.partner } : {}),
			cheers: loud.cheers
		},
		duets: named.flatMap((e) =>
			e.partner ? [{ songId: e.songId, song: e.song, singer: e.singer, partner: e.partner, cheers: e.cheers }] : []
		),
		firsts: firstsOf(singers.filter((id) => !hidden.has(id))).map((singerId) => ({ singerId })),
		privateCount: singers.filter((id) => hidden.has(id)).length
	};
}

/**
 * `MeView.tonight` from the same sung entries: the songs `me` sang or joined, newest first. Yours only, so it lists
 * an opted-out person's own songs; a partner who opted out is left off it.
 */
export function myTonightOf(
	sung: readonly SungEntry[],
	me: PersonId,
	hidden: ReadonlySet<PersonId> = NOBODY
): MyPerformanceTonight[] {
	return sung
		.filter((e) => e.singer.singerId === me || e.partner?.singerId === me)
		.reverse()
		.map((e) => {
			const other = e.singer.singerId === me ? e.partner : e.singer;
			return {
				songId: e.songId,
				song: e.song,
				cheers: e.cheers,
				...(other && !hidden.has(other.singerId) ? { partner: other } : {})
			};
		});
}

/** party.js's duet pattern, used when the lyrics carry no part per line. */
export const DEFAULT_PARTS = ['a', 'b', 'both', 'a', 'b', 'both', 'a', 'both'] as const;

/** Who sings each lyric line: the singer, the partner or 'both'. A solo is the singer on every line. */
export function parts(
	turn: Pick<Turn, 'singer' | 'partner'>,
	lyricParts: readonly ('a' | 'b' | 'both')[] = DEFAULT_PARTS
): (PersonId | 'both')[] {
	const partner = turn.partner;
	return lyricParts.map((p) => (!partner || p === 'a' ? turn.singer.singerId : p === 'b' ? partner.singerId : 'both'));
}

/** A song's state tonight: one that failed earlier tonight can't be made for the rest of the night. */
export function state(song: Pick<Song, 'id' | 'state'>, failedTonight: ReadonlySet<SongId>): SongState {
	return failedTonight.has(song.id) ? 'cant' : song.state;
}

type LineTurn = Pick<Turn, 'singer' | 'partner' | 'songId'> & Partial<Pick<Turn, 'status'>>;
type Stage = Pick<Now, 'turnId' | 'singer' | 'partner' | 'songId'>;

/**
 * The turn every screen names as next: the first waiting turn in line order. A `picking` turn is never it: its song
 * failed and it keeps its place until its singer picks another (D-11). Nor is a `failed` one: its song can't be made,
 * so it can't start. A song still being made holds its slot as next (G-23, #3150). `picking` set names a `picking`
 * turn too (the TV's "Picking another song", T-02 §5).
 */
function playsNextOf(
	lineOrder: readonly TurnId[],
	turns: ReadonlyMap<TurnId, Partial<Pick<Turn, 'status'>>>,
	{ picking = false, not }: { picking?: boolean; not?: TurnId } = {}
): TurnId | null {
	return (
		lineOrder.find((id) => {
			const t = turns.get(id);
			return t && (picking || t.status !== 'picking') && t.status !== 'failed' && id !== not;
		}) ?? null
	);
}

/**
 * The turn every screen names as next: the one the server plays next (`playsNextOf`, #4498, #4789). It comes back with
 * `again` when its song or someone on it is on stage now, so T-04 says "Then again" (R4C-19, #4304, #4493). The TV
 * alone passes `picking`: T-02 and T-04 name that turn with "Picking another song" (T-02 §5), while phones and the
 * call-up still pass over it (#4305).
 */
export function nextUpOf(
	lineOrder: readonly TurnId[],
	turns: ReadonlyMap<TurnId, LineTurn>,
	now: Stage | null,
	{ picking = false }: { picking?: boolean } = {}
): { turnId: TurnId; again: boolean } | null {
	const onStage = new Set(now ? [now.singer.singerId, now.partner?.singerId] : []);
	const first = playsNextOf(lineOrder, turns, { picking, not: now?.turnId });
	if (!first) return null;
	const t = turns.get(first)!;
	const again =
		t.songId === now?.songId || onStage.has(t.singer.singerId) || !!(t.partner && onStage.has(t.partner.singerId));
	return { turnId: first, again };
}

/**
 * Minutes until the turn with `ahead` waiting turns before it starts: what's left of the song on stage, plus
 * each turn ahead's song, rounded up, at least 1. `ahead = lineOrder.length` previews a new song (R13). An intro waits
 * on its singer's Start (D-37), so it adds no fixed time (#5260).
 */
export function etaOf(
	line: {
		lineOrder: readonly TurnId[];
		turns: ReadonlyMap<TurnId, Pick<Turn, 'songId'>>;
		songs: ReadonlyMap<SongId, Pick<Song, 'durationSec'>>;
		now: Pick<Now, 'durationSec' | 'positionSec'> | null;
	},
	ahead: number
): number {
	let sec = line.now ? Math.max(0, line.now.durationSec - line.now.positionSec) : 0;
	for (const id of line.lineOrder.slice(0, ahead))
		sec += line.songs.get(line.turns.get(id)?.songId ?? '')?.durationSec ?? 0;
	return Math.max(1, Math.ceil(sec / 60));
}

/** `etaOf(line, i)` for every `i` in the line, in one pass (#4244): the same sum, added in the same order, so each
 *  answer is the same number the phone's `etaOf` gets. */
export function etasOf(line: Parameters<typeof etaOf>[0]): number[] {
	let sec = line.now ? Math.max(0, line.now.durationSec - line.now.positionSec) : 0;
	return line.lineOrder.map((id) => {
		const eta = Math.max(1, Math.ceil(sec / 60));
		sec += line.songs.get(line.turns.get(id)?.songId ?? '')?.durationSec ?? 0;
		return eta;
	});
}

/**
 * Where you stand tonight, for the Now bar (G-18 §7): singing (lead or partner) beats next beats in line beats out
 * (every turn stepped out, songs kept) beats browsing. Next is the turn every screen names next (`playsNextOf`,
 * #4789), so a `picking` turn in 1st place makes nobody next but the turn behind it; or it is your turn in 1st place
 * whose song can't play, so the bar says why (`problem`, D-11, D-12): a `picking` turn's song failed tonight, as a
 * `failed` one's can't be made. Your place and eta are the server's (D-25), never computed here; a later round's turn
 * has no place, so its index stands in.
 */
export function myStatusOf(
	p: {
		me: { singerId: PersonId } | null;
		now: Pick<Now, 'singer' | 'partner' | 'state' | 'durationSec' | 'positionSec' | 'positionAt'> | null;
		turns: ReadonlyMap<
			TurnId,
			Pick<Turn, 'mine' | 'out' | 'place' | 'etaMin'> & Partial<Pick<Turn, 'status' | 'ready'>>
		>;
		lineOrder: readonly TurnId[];
	},
	nowMs: number
): MyStatus {
	const me = p.me?.singerId;
	if (!me) return { kind: 'browsing' };
	const now = p.now;
	if (now && now.state !== 'failed' && (now.singer.singerId === me || now.partner?.singerId === me)) {
		return { kind: 'singing', leftSec: Math.max(0, Math.round(now.durationSec - playheadSec(now, nowMs))) };
	}
	const mine = (id: TurnId) => {
		const t = p.turns.get(id);
		return !!t?.mine && !t.out;
	};
	const pick = playsNextOf(p.lineOrder, p.turns);
	// The turn of yours the server plays next, else your first in the line.
	const i = pick && mine(pick) ? p.lineOrder.indexOf(pick) : p.lineOrder.findIndex(mine);
	if (i >= 0) {
		const t = p.turns.get(p.lineOrder[i]!)!;
		const place = t.place ?? i + 1;
		const etaMin = t.etaMin ?? undefined;
		const problem =
			t.status === 'failed' || t.status === 'picking' ? 'failed' : t.status === 'held' ? 'held' : undefined;
		const next = p.lineOrder[i] === pick || (place === 1 && !!problem);
		const ready = next && t.ready === true;
		return {
			kind: next ? 'next' : 'in-line',
			place,
			etaMin,
			...(problem && { problem }),
			...(ready && { ready })
		};
	}
	for (const t of p.turns.values()) if (t.mine && t.out) return { kind: 'out' };
	return { kind: 'browsing' };
}

/** How far back the room's reaction looks (G-27 §4). */
export const ROOM_REACTION_MS = 10_000;

/**
 * The room's reaction (G-27 §4, 03 D-06): the most frequent kind in the cheer bursts of the last 10 s, so the phone
 * can pulse it. The server sends no such field. A tie goes to the kind heard most recently; none in the window is null.
 * Emoji cheers (#5933) have no button to pulse, so they don't count.
 */
export function roomReactionOf(
	recent: readonly Pick<ReactionBurst, 'kind' | 'at'>[],
	nowMs: number
): Exclude<ReactionBurst['kind'], 'emoji'> | null {
	const count = new Map<Exclude<ReactionBurst['kind'], 'emoji'>, { n: number; last: number }>();
	for (const b of recent) {
		if (b.kind === 'emoji') continue;
		const at = Date.parse(b.at);
		if (!(nowMs - at <= ROOM_REACTION_MS && at <= nowMs)) continue;
		const c = count.get(b.kind) ?? { n: 0, last: 0 };
		count.set(b.kind, { n: c.n + 1, last: Math.max(c.last, at) });
	}
	let best: Exclude<ReactionBurst['kind'], 'emoji'> | null = null;
	let top = { n: 0, last: 0 };
	for (const [kind, c] of count) if (c.n > top.n || (c.n === top.n && c.last > top.last)) [best, top] = [kind, c];
	return best;
}
