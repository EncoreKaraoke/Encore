// #5676: a song's instrumental gaps, read off its LyricDoc (D-47). Lines are timed by forced alignment on the vocals
// stem, so a line ends where the voice stops: the gaps in the doc are the detection, and no other detector runs. The
// TV's Instrumental row (T-04 §5), the phones and the server's "skip to the next line" (03 D-05 Skip a break) all read
// this one rule. Pure. Relative imports only: server.ts reaches this.
import type { LyricLine } from './contract/state';

/** A line's time span in seconds, as the TV's built lines carry it. */
export interface Span {
	start?: number | null;
	end?: number | null;
}

/** The part of a LyricDoc line (ms) its span is read from. */
type DocLine = Pick<LyricLine, 'startMs' | 'endMs'> & {
	words: readonly Pick<LyricLine['words'][number], 'startMs' | 'endMs'>[];
};

/** T-04 §5: a gap this long in the lyric doc is Instrumental, with its countdown. */
export const INSTRUMENTAL_GAP_SEC = 8;

/** Is the gap before line `next` (from the line before it, or the song's start) an instrumental one (#5004)? */
export function longGap(lines: readonly Span[], next: number): boolean {
	const line = lines[next];
	if (!line) return false;
	return line.start! - (lines[next - 1]?.end ?? 0) >= INSTRUMENTAL_GAP_SEC;
}

/** D-05 Skip a break: a gap this long can be skipped. */
export const SKIP_GAP_SEC = 12;
/** A phone offers the skip while more than this much of the gap is left. */
export const SKIP_SHOWN_SEC = 7;
/** The server takes a skip while more than this much is left: 2 s past the phone's, for a tap still in flight. */
export const SKIP_TAKEN_SEC = 5;
/** A skip lands this long before the next line, so the singer gets a bar of music and the line's count. */
export const SKIP_LEAD_SEC = 4;
/** ...moved back to a beat onset no more than this far before it. */
export const SKIP_SNAP_SEC = 1;

/** One instrumental gap. `next` is the index of the line it ends at, or the line count for the outro, which runs from
 *  the last line's end to the song's end. `from` and `to` are seconds on the song's clock. */
export interface Gap {
	next: number;
	from: number;
	to: number;
}

/** The doc's lines as the TV builds them (`buildLines`): the lines with a time, each from its start to the later of
 *  its end and its last word's. A line with no words is kept only when it has a span of its own (line timing, #5514).
 *  Seconds, the song's own offset already in the doc. */
export function spansOf(doc: { lines: readonly DocLine[] }): Span[] {
	return doc.lines.flatMap((l) => {
		const words = l.words.filter((w) => w.endMs >= w.startMs);
		if (!words.length && !(l.endMs > l.startMs)) return [];
		const end = Math.max(l.endMs, words.at(-1)?.endMs ?? l.endMs);
		return [{ start: l.startMs / 1000, end: end / 1000 }];
	});
}

/** Every gap of at least `min` seconds (the Instrumental row's 8 by default), intro and outro included. The outro
 *  needs the song's length; with none known (0) it is never found. A doc whose lines are all at 0 (unsynced lyrics,
 *  whose null times the doc writes as 0) has no gaps. */
export function gapsOf(lines: readonly Span[], durationSec: number, min = INSTRUMENTAL_GAP_SEC): Gap[] {
	if (!lines.some((l) => (l.end ?? 0) > 0)) return [];
	const gaps: Gap[] = [];
	for (let next = 0; next <= lines.length; next++) {
		const from = lines[next - 1]?.end ?? 0;
		const to = next < lines.length ? lines[next]!.start! : durationSec;
		if (to - from >= min) gaps.push({ next, from, to });
	}
	return gaps;
}

/** The skippable gap ending at line `next` (the line count for the outro), or null: none that long there. */
export function skipGap(lines: readonly Span[], durationSec: number, next: number): Gap | null {
	return gapsOf(lines, durationSec, SKIP_GAP_SEC).find((g) => g.next === next) ?? null;
}

/** Is the playhead `pos` inside `gap` with more than `left` seconds of it to go? */
export const inGap = (gap: Gap, pos: number, left: number): boolean => pos >= gap.from && gap.to - pos > left;

/** Where a skip of `gap` lands: `SKIP_LEAD_SEC` before its next line, moved back to the latest beat onset (ms, in
 *  order) no more than `SKIP_SNAP_SEC` before that. Never before the gap's start. */
export function skipLanding(gap: Gap, onsetsMs: readonly number[] = []): number {
	const at = gap.to - SKIP_LEAD_SEC;
	let snapped = at;
	for (const ms of onsetsMs) {
		const sec = ms / 1000;
		if (sec > at) break;
		if (sec >= at - SKIP_SNAP_SEC) snapped = sec;
	}
	return Math.max(gap.from, snapped);
}
