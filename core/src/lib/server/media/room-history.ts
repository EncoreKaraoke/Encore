// #2881: The room loves' history head, folded from the play log. Aggregate only: the log has no singer column.
import type { RoomHistory } from '../../contract';
import type { EncoreApp } from '../app';
import type { PlayCount } from './play-log-repository';

export const WEEKS = 12;
const WEEK_MS = 7 * 86_400_000;
const TOP_ARTISTS = 5;

/** Plays per week, oldest first: week 11 is the 7 days up to `now`. */
export function weeksOf(ats: number[], now: number): number[] {
	const weeks = Array<number>(WEEKS).fill(0);
	for (const at of ats) {
		const back = Math.floor((now - at) / WEEK_MS);
		if (back >= 0 && back < WEEKS) weeks[WEEKS - 1 - back]! += 1;
	}
	return weeks;
}

/** The most sung artists; a song with no artist name is left out of the rollup, not of `sung`. */
export function artistsOf(
	songs: PlayCount[],
	artistOf: (mediaId: string) => string | undefined
): RoomHistory['artists'] {
	const sings = new Map<string, number>();
	for (const s of songs) {
		const name = artistOf(s.mediaId);
		if (name) sings.set(name, (sings.get(name) ?? 0) + s.plays);
	}
	return [...sings]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, TOP_ARTISTS)
		.map(([name, n]) => ({ name, sings: n }));
}

export function roomHistory(app: EncoreApp): RoomHistory {
	const now = app.now();
	const log = app.playLog;
	return {
		sung: log.total(),
		weeks: weeksOf(
			log.since(now - WEEKS * WEEK_MS).map((p) => p.at),
			now
		),
		// The canonical artist only: the raw `artist` column holds the uploader (schema.ts).
		// shortcut: reads every song's count and rolls up in memory; a GROUP BY joined to media when the log is large.
		artists: artistsOf(log.topSongs(Number.MAX_SAFE_INTEGER), (id) => app.mediaById.get(id)?.artistCanonical)
	};
}
