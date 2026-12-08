// G-24 §3.3 Singing, the pure parts: where the song is now, and which lyric line the card shows. The phone follows the
// server's playhead (`positionSec` at `positionAt`, D-37) and reads the turn's `LyricDoc`, the same lines the TV shows
// (D-47); it never reads beat data on the singer's own phone (AR-41).
import type { LyricLine, Now } from '$lib/contract/state';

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
	/** The line being sung, or null before the first. */
	current: LyricLine | null;
	/** The one after it (the first line before the song's words start). */
	next: LyricLine | null;
}

/** The card's two lines at `sec` (§3.3 row 5): the last line that has started, and the one after it. */
export function lyricAt(lines: readonly LyricLine[], sec: number): LyricAt {
	const ms = sec * 1000;
	let i = -1;
	for (let j = 0; j < lines.length; j++) if (lines[j]!.startMs <= ms) i = j;
	return { current: i >= 0 ? lines[i]! : null, next: lines[i + 1] ?? null };
}

/** A word of the sung line, with its time and the gap after it as the line's own text has it (the server joins a
 *  line's words by the TV's rule, so CJK characters have none). */
export interface FillWord {
	text: string;
	gap: string;
	startMs: number;
	endMs: number;
}

/** The sung line's words, each wiped in pink over its own time (#3694). A line with no timed words is one word over
 *  the line's own span, so it still fills. */
export function fillWords(line: LyricLine): FillWord[] {
	const timed = line.words.filter(
		(w) => Number.isFinite(w.startMs) && Number.isFinite(w.endMs) && w.endMs >= w.startMs
	);
	if (!timed.length) return [{ text: line.text, gap: '', startMs: line.startMs, endMs: line.endMs }];
	// Each word's place in the line's text, in order; a word the text doesn't hold is spaced like Latin.
	let at = 0;
	const ends = timed.map((w) => {
		const i = line.text.indexOf(w.text, at);
		return i < 0 ? -1 : (at = i + w.text.length);
	});
	return timed.map((w, i) => {
		const next = timed[i + 1];
		const from = ends[i]!;
		const to = next && from >= 0 ? line.text.indexOf(next.text, from) : -1;
		const gap = !next ? '' : to >= 0 ? line.text.slice(from, to) : ' ';
		return { text: w.text, gap, startMs: w.startMs, endMs: w.endMs };
	});
}
