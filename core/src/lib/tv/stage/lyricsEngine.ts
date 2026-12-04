// ENC-TVF-010 (04 §4.2, TV-08, TV-20..25): the new TV's lyric engine. `buildLines` turns a LyricsDoc into C11's built
// lines once per song: rows split at 28 characters, each word's time and place in its row, the duet part. The engine
// gives each row of a line one clip-and-mirror WAAPI pair (TV-21), built when LyricRow mounts it one line ahead, and
// lets the song clock drive them: a 10 fps read of the clock moves the current line at most once per line (TV-23) and
// corrects an animation only past 50 ms of drift (TV-22). Nothing runs per word. See docs/FRONTEND.md#the-tvs-lyric-engine-tvf-010.
import { DEFAULT_PARTS } from '$lib/party/derive';
import { onFrame } from '../frame';
import type { createClock } from '../clock';
import { lineBounds, wordGap, type LyricsDoc, type LyricWord } from '../lyrics';
import type { BuiltLine, LinePart } from './types';

/** TV-08: a longer line splits into two rows at build. */
export const ROW_MAX_CHARS = 28;
/** TV-22: drift below this is left alone. */
export const DRIFT_MS = 50;
/** TV-22: how often the loop reads the clock (read-only, never per word). */
export const CHECK_FPS = 10;

/** What the engine reads of the song clock (04 TV-33): the heard position and whether it runs. */
export type SongClock = Pick<ReturnType<typeof createClock>, 'songSec' | 'playing'>;

/** A word's time and where its letters sit in its row's text. */
export interface TimedWord {
	start: number;
	end: number;
	from: number;
	to: number;
}
/** One row's span and words; `start` is its first word's start, so a second row starts later (TV-21's delay). */
export interface RowTiming {
	start: number;
	end: number;
	words: TimedWord[];
}

/** The split point of a too-long line: the word boundary nearest the middle of its text, never three rows. */
function splitAt(words: readonly LyricWord[]): number {
	const text = words.map((w, i) => w.word + wordGap(words, i));
	const total = text.join('').trimEnd().length;
	let at = 0;
	let best = 0;
	let bestGap = Infinity;
	for (let i = 0; i < words.length - 1; i++) {
		at += text[i]!.length;
		const gap = Math.abs(total / 2 - at);
		if (gap < bestGap) [best, bestGap] = [i + 1, gap];
	}
	return best;
}

function rowOf(words: readonly LyricWord[]): { text: string; timing: RowTiming } {
	let text = '';
	const timed = words.map((w, i) => {
		const from = text.length;
		text += w.word;
		const to = text.length;
		if (i < words.length - 1) text += wordGap(words, i);
		return { start: w.start, end: w.end, from, to };
	});
	return { text, timing: { start: timed[0]!.start, end: timed.at(-1)!.end, words: timed } };
}

/** TV-08: one row, or two split near the middle when the line is over `ROW_MAX_CHARS`. */
export function splitRows(words: readonly LyricWord[]): { text: string; timing: RowTiming }[] {
	const text = words.map((w, i) => w.word + wordGap(words, i)).join('');
	if (text.trimEnd().length <= ROW_MAX_CHARS || words.length < 2) return [rowOf(words)];
	const at = splitAt(words);
	return [rowOf(words.slice(0, at)), rowOf(words.slice(at))];
}

const PARTS = new Set(['a', 'b', 'both']);

/** TV-24: each line's part, as `parts()` reads it: the document's own when every line has one, else party.js's
 *  pattern. A solo has no duet lines. */
function partsOf(doc: LyricsDoc, duet: boolean): LinePart[] {
	if (!duet) return doc.lines.map(() => null);
	const own = doc.lines.every((l) => PARTS.has(l.part ?? ''));
	return doc.lines.map((l, i) => (own ? (l.part as LinePart) : DEFAULT_PARTS[i % DEFAULT_PARTS.length]!));
}

/** The built lines of a song: timed lines only (a line with no timed words can't be sung along), in order. */
export function buildLines(doc: LyricsDoc, duet: boolean): BuiltLine[] {
	const part = partsOf(doc, duet);
	return doc.lines.flatMap((line, i) => {
		const words = line.words.filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
		const bounds = lineBounds(line);
		if (!words.length || !bounds) return [];
		const rows = splitRows(words);
		return [
			{
				id: `l${i}`,
				rows: rows.map((r) => r.text) as BuiltLine['rows'],
				part: part[i] ?? null,
				start: bounds[0],
				end: Math.max(bounds[1], rows.at(-1)!.timing.end),
				timing: rows.map((r) => r.timing)
			}
		];
	});
}

/** The line being sung at `pos`, else the last one that ended (lit through a gap), else 0 before the first. */
export function lineAt(lines: readonly Pick<BuiltLine, 'start' | 'end'>[], pos: number): number {
	let at = 0;
	for (const [i, l] of lines.entries()) {
		if (pos < l.start!) break;
		at = i;
		if (pos < l.end!) break;
	}
	return at;
}

/** TV-25: whole seconds until the next line starts, or null while one is being sung or none is left. */
export function instrumentalSec(lines: readonly Pick<BuiltLine, 'start' | 'end'>[], pos: number): number | null {
	if (lines.some((l) => pos >= l.start! && pos < l.end!)) return null;
	const next = lines.find((l) => l.start! > pos);
	return next ? Math.ceil(next.start! - pos) : null;
}

/** TV-22: is the animation far enough from the clock to correct? */
export const drifted = (animMs: number, clockMs: number): boolean => Math.abs(animMs - clockMs) > DRIFT_MS;

/** A word's left and right edge in its row, in px from the row's left. */
export interface WordEdge {
	left: number;
	right: number;
}

/** TV-21: the wipe's keyframes for one row of `width` px: the clip reaches each word's left edge at its start and
 *  its right edge at its end, as offsets of the row's span; the fill holds still by the mirror. */
export function rowKeyframes(
	row: RowTiming,
	edges: readonly WordEdge[],
	width: number
): { wipe: Keyframe[]; fill: Keyframe[] } {
	const span = Math.max(row.end - row.start, 0.001);
	const at = (t: number) => Math.min(1, Math.max(0, (t - row.start) / span));
	const points: [number, number][] = [[0, 0]];
	row.words.forEach((w, i) => {
		const e = edges[i] ?? { left: 0, right: 0 };
		points.push([at(w.start), e.left], [at(w.end), e.right]);
	});
	points.push([1, width]);
	// Offsets must never go back; an edge never moves the clip backwards either.
	let o = 0;
	let x = 0;
	const steps = points.map(([offset, px]) => [(o = Math.max(o, offset)), (x = Math.max(x, px))] as const);
	return {
		wipe: steps.map(([offset, px]) => ({ offset, transform: `translateX(${px - width}px)` })),
		fill: steps.map(([offset, px]) => ({ offset, transform: `translateX(${width - px}px)` }))
	};
}

/** Each word's edges in the row, one Range pass per word at build (TV-58), relative to the row's own box. */
export function measureEdges(text: Text, row: RowTiming): WordEdge[] {
	const box = (text.parentElement ?? (text.parentNode as Element)).getBoundingClientRect();
	const range = document.createRange();
	return row.words.map((w) => {
		range.setStart(text, Math.min(w.from, text.length));
		range.setEnd(text, Math.min(w.to, text.length));
		const r = range.getBoundingClientRect();
		return { left: r.left - box.left, right: r.right - box.left };
	});
}

/** One row's clip-and-mirror pair: created, played, paused and cancelled together (TV-21). */
interface Pair {
	line: BuiltLine;
	anims: [Animation, Animation];
}

export interface RowParts {
	wipe: HTMLElement;
	fill: HTMLElement;
	/** The row's base text node, measured once. */
	text: Text;
}

/** The engine for one song on one stage. `onLine` hears the current line change, at most once per line; `onCount`
 *  hears the instrumental countdown change, at most once a second. */
export function createLyricsEngine(o: {
	clock: SongClock;
	lines: readonly BuiltLine[];
	onLine: (index: number) => void;
	onCount: (sec: number | null) => void;
}) {
	const pairs = new Set<Pair>();
	let current = -1;
	let count: number | null = null;
	let running: boolean | null = null;

	/** Where a line's animations should be now: ms since the line's start (a second row runs on its own delay). */
	const lineMs = (line: BuiltLine, pos: number) => (pos - line.start!) * 1000;

	function sync(pair: Pair, pos: number, force: boolean): void {
		const want = lineMs(pair.line, pos);
		const [wipe, fill] = pair.anims;
		const have = Number(wipe.currentTime ?? 0);
		if (force || drifted(have, want)) wipe.currentTime = fill.currentTime = want;
	}

	function check(): void {
		const pos = o.clock.songSec();
		const at = lineAt(o.lines, pos);
		const moved = at !== current;
		if (moved) {
			current = at;
			o.onLine(at);
		}
		const left = instrumentalSec(o.lines, pos);
		if (left !== count) {
			count = left;
			o.onCount(left);
		}
		const playing = o.clock.playing;
		const changed = playing !== running || moved;
		running = playing;
		for (const p of pairs) arm(p, pos, changed);
	}

	/** Only the current line's pairs run, so only they hold a compositor layer (04 §4); the rest wait paused where
	 *  the clock puts them. A pair is played or paused only when that changes, never per check. */
	function arm(p: Pair, pos: number, changed: boolean): void {
		const run = o.clock.playing && o.lines.indexOf(p.line) === current;
		if (changed) for (const a of p.anims) a[run ? 'play' : 'pause']();
		if (run || changed) sync(p, pos, changed);
	}

	const stop = onFrame(check, { fps: CHECK_FPS });

	return {
		/** LyricRow, as it mounts a row one line ahead: measure it, build its pair, start it where the clock is. */
		row(line: BuiltLine, index: number, el: RowParts): () => void {
			const timing = line.timing?.[index];
			if (!timing) return () => {};
			const width = el.text.parentElement?.getBoundingClientRect().width ?? 0;
			const kf = rowKeyframes(timing, measureEdges(el.text, timing), width);
			// `backwards` holds the start through a second row's delay; never `forwards`, so no layer lingers (TV-73).
			// Finished, a row shows sung by its own style (the wipe's rest is in place), with nothing written.
			const timingOpts: KeyframeAnimationOptions = {
				duration: Math.max(timing.end - timing.start, 0.001) * 1000,
				delay: (timing.start - line.start!) * 1000,
				easing: 'linear',
				fill: 'backwards'
			};
			const anims: [Animation, Animation] = [
				el.wipe.animate(kf.wipe, timingOpts),
				el.fill.animate(kf.fill, timingOpts)
			];
			const pair: Pair = { line, anims };
			pairs.add(pair);
			arm(pair, o.clock.songSec(), true);
			return () => {
				pairs.delete(pair);
				for (const a of anims) a.cancel();
			};
		},
		/** TV-22: a seek or a key change: every pair goes to the clock at once. */
		resync(): void {
			running = null;
			check();
		},
		destroy(): void {
			stop();
			for (const p of pairs) for (const a of p.anims) a.cancel();
			pairs.clear();
		}
	};
}

export type LyricsEngine = ReturnType<typeof createLyricsEngine>;
