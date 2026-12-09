// G-24 §3.3 Singing, the pure parts: which lyric line the card shows. The phone follows the server's playhead
// (`playheadSec`, D-37) and reads the turn's `LyricDoc`, the same lines the TV shows (D-47); it never reads beat data
// on the singer's own phone (AR-41).
import type { LyricDoc, LyricLine } from '$lib/contract/state';
import { request } from '$lib/party/api';

/** The turn's lyrics, as the TV reads them: each line with its duet part for this turn (D-47). */
export const turnLyricsUrl = (turnId: string): string => `/api/tv/turns/${encodeURIComponent(turnId)}/lyrics`;

/** The turn's lines through the typed client; any failure is none ("No lyrics"), and it never throws (#4006). */
export async function turnLyrics(
	turnId: string,
	signal: AbortSignal,
	fetchFn: typeof fetch = fetch
): Promise<LyricLine[]> {
	const res = await request<LyricDoc>(turnLyricsUrl(turnId), { method: 'GET', signal }, fetchFn);
	return res.ok ? (res.data?.lines ?? []) : [];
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

/** Ms from `sec` until the card or the time under it can next change: the next line's start, or the time's next
 *  second, whichever is first. */
export function nextReadMs(lines: readonly LyricLine[], sec: number): number {
	const ms = sec * 1000;
	let at = (Math.floor(sec) + 1) * 1000;
	for (const l of lines) if (l.startMs > ms && l.startMs < at) at = l.startMs;
	return at - ms;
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
