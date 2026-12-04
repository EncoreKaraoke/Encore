// The party.js derivations as pure functions the server and every client share (01 §4.1, AR-07, AR-12).
// Relative imports only: the server loads this file too (00 §6.3).
import type { Now, PersonId, PersonRef, RecapTotals, Song, SongId, SongState, Turn, TurnId } from './types';

type SungEntry = Pick<NonNullable<RecapTotals['loud']>, 'turnId' | 'songId' | 'singer' | 'cheers'> & {
	partner?: PersonRef | null;
};

/** Cheers are counted in people: never more than the people here minus the song's singers. */
export function cap(entry: { cheers?: number; partner?: PersonRef | null }, here: number): number {
	const free = here - (entry.partner ? 2 : 1);
	return Math.max(0, Math.min(entry.cheers ?? 0, free));
}

/**
 * The recap totals over the songs sung so far. `firstsOf` gets everyone who sang, in the order they first
 * sang, and returns those on their first night, in the order to show them.
 */
export function recapOf(
	sung: readonly SungEntry[],
	here: number,
	firstsOf: (singerIds: PersonId[]) => PersonId[]
): RecapTotals {
	const singers = [...new Set(sung.flatMap((e) => [e.singer.singerId, ...(e.partner ? [e.partner.singerId] : [])]))];
	const loud = sung.reduce<SungEntry | null>((b, e) => (!b || e.cheers > b.cheers ? e : b), null);
	return {
		songs: sung.length,
		singers: singers.length,
		people: here,
		cheers: sung.reduce((t, e) => t + e.cheers, 0),
		loud: loud && {
			turnId: loud.turnId,
			songId: loud.songId,
			singer: loud.singer,
			...(loud.partner ? { partner: loud.partner } : {}),
			cheers: loud.cheers
		},
		duets: sung.flatMap((e) =>
			e.partner ? [{ songId: e.songId, singer: e.singer, partner: e.partner, cheers: e.cheers }] : []
		),
		firsts: firstsOf(singers).map((singerId) => ({ singerId })),
		// shortcut: nobody opts out of the recap yet; API-055 counts them.
		privateCount: 0
	};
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
 * The turn the TV names as next: never the turn or song on stage, and never anyone singing now (R4C-19).
 * When only such turns are left, the first of them comes back with `again`. A `picking` turn is never named: its
 * song failed and it keeps its place until its singer picks another (D-11).
 */
export function nextUpOf(
	lineOrder: readonly TurnId[],
	turns: ReadonlyMap<TurnId, LineTurn>,
	now: Stage | null
): { turnId: TurnId; again: boolean } | null {
	const onStage = new Set(now ? [now.singer.singerId, now.partner?.singerId] : []);
	const rest = lineOrder.filter((id) => {
		const t = turns.get(id);
		return t && t.status !== 'picking' && id !== now?.turnId && t.songId !== now?.songId;
	});
	const free = rest.find((id) => {
		const t = turns.get(id)!;
		return !onStage.has(t.singer.singerId) && !(t.partner && onStage.has(t.partner.singerId));
	});
	if (free) return { turnId: free, again: false };
	return rest[0] ? { turnId: rest[0], again: true } : null;
}

/**
 * Minutes until the turn with `ahead` waiting turns before it starts: what's left of the song on stage, plus
 * each turn ahead's song and intro, rounded up, at least 1. `ahead = lineOrder.length` previews a new song (R13).
 */
export function etaOf(
	line: {
		lineOrder: readonly TurnId[];
		turns: ReadonlyMap<TurnId, Pick<Turn, 'songId'>>;
		songs: ReadonlyMap<SongId, Pick<Song, 'durationSec'>>;
		now: Pick<Now, 'durationSec' | 'positionSec'> | null;
	},
	ahead: number,
	songIntroMs: number
): number {
	let sec = line.now ? Math.max(0, line.now.durationSec - line.now.positionSec) : 0;
	for (const id of line.lineOrder.slice(0, ahead)) {
		const song = line.songs.get(line.turns.get(id)?.songId ?? '');
		if (song) sec += song.durationSec + songIntroMs / 1000;
	}
	return Math.max(1, Math.ceil(sec / 60));
}
