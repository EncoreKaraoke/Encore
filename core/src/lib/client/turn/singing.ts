// G-24 §3.3 Singing, the pure parts: where the song is now, and which lyric line the card shows. The phone follows the
// server's playhead (`positionSec` at `positionAt`, D-37) and reads the turn's `LyricDoc`, the same lines the TV shows
// (D-47); it never reads beat data on the singer's own phone (AR-41).
import type { LyricLine, Now } from '$lib/contract/state';
import type { RowWord } from '$lib/lyrics/rows';

/** The turn's lyrics, as the TV reads them: each line with its duet part for this turn (D-47). */
export const turnLyricsUrl = (turnId: string): string => `/api/tv/turns/${encodeURIComponent(turnId)}/lyrics`;

/** Seconds into the song at `clockMs`: moving while it plays, held while paused, never past its length. */
export function positionAt(
	now: Pick<Now, 'state' | 'positionSec' | 'positionAt' | 'durationSec'>,
	clockMs: number
): number {
	const moving = now.state === 'playing' || now.state === 'instrumental';
	const sec = moving ? now.positionSec + Math.max(0, clockMs - Date.parse(now.positionAt)) / 1000 : now.positionSec;
	return Math.min(Math.max(0, sec), now.durationSec || Infinity);
}

export interface LyricAt {
	/** The line being sung's index, or -1 before the first. */
	index: number;
	/** The line being sung, or null before the first. */
	current: LyricLine | null;
	/** The one after it (the first line before the song's words start). */
	next: LyricLine | null;
}

/** The card's two lines at `sec` (§3.3 row 5): the last line that has started, and the one after it. A line stays
 *  the sung one, lit through, until the next starts. */
export function lyricAt(lines: readonly LyricLine[], sec: number): LyricAt {
	const ms = sec * 1000;
	let i = -1;
	for (let j = 0; j < lines.length; j++) if (lines[j]!.startMs <= ms) i = j;
	return { index: i, current: i >= 0 ? lines[i]! : null, next: lines[i + 1] ?? null };
}

/** A line's words as the TV's lyric engine reads them (seconds), for its rows and its word-timed wipe (#3694). A
 *  line with no timed words is one word over the line, so it still fills as it is sung. */
export function lineWords(line: LyricLine): RowWord[] {
	const words = line.words
		.filter((w) => w.text && Number.isFinite(w.startMs) && Number.isFinite(w.endMs) && w.endMs >= w.startMs)
		.map((w) => ({ word: w.text, start: w.startMs / 1000, end: w.endMs / 1000 }));
	if (words.length) return words;
	return [{ word: line.text, start: line.startMs / 1000, end: Math.max(line.endMs, line.startMs) / 1000 }];
}
