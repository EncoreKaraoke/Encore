// ENC-TVF-010 (04 §4.2, TV-08, TV-20..25): the new TV's lyric engine. `buildLines` turns a LyricsDoc into C11's built
// lines once per song: rows split past 38 width units (31 in a duet), each word's time and place in its row, the duet
// part. The engine
// gives each row of a line one clip-and-mirror WAAPI pair (TV-21), built when LyricRow mounts it one line ahead, and
// lets the song clock drive them: a 10 fps read of the clock moves the current line at most once per line (TV-23) and
// corrects an animation only past 50 ms of drift (TV-22). Nothing runs per word. See docs/FRONTEND.md#the-tvs-lyric-engine-tvf-010.
import { DEFAULT_PARTS } from '$lib/party/derive';
import { onFrame } from '../frame';
import { noteDrift, probe } from '../debug';
import type { createClock } from '../clock';
import { lineBounds, wordGap, type LyricLine, type LyricsDoc, type LyricWord } from '../lyrics';
import { gapsOf } from '../../lyric-gaps';
import type { BuiltLine, LinePart } from './types';

/** TV-08: a longer line splits into rows at build. The owner's ruling (#3590) fills the row to the column's edge less a
 *  little: the sign face runs about 18 px a character at the 48 px lyric size, and 38 filled T-04's old 698 px column.
 *  The next-gen lyric box is the whole safe frame, 54 rem (864 px at 960, #6272), so 46 is about 830 of it. At the
 *  default look; `rowCap` divides them by the room's lyric size. */
export const ROW_MAX_CHARS = 46;
/** A duet line on T-04 names its singer with a voice mark, about 19 px and a gap (832 px left). */
export const MARK_ROW_MAX_CHARS = 44;
/** A Both line's chip, and T-14's singer chips, take about 100 to 111 px and a gap (about 740 px left). */
export const DUET_ROW_MAX_CHARS = 40;
/** What sits before a line's rows: nothing (a solo, an unattributed line), T-04's voice mark, or a chip. */
export type RowLabel = 'none' | 'mark' | 'chip';

/** TV-08, DL-BLD-182: the caps count width, a full-width character (CJK, kana, Hangul, full-width punctuation) as 3,
 *  about 1 em against the sign face's ~0.375 em, so 12 CJK characters fit a row. */
const FULL_WIDTH = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}、-〿！-｠￠-￦]/u;
export const widthOf = (s: string): number => [...s].reduce((n, c) => n + (FULL_WIDTH.test(c) ? 3 : 1), 0);
/** TV-79: never at a row's start (closing marks, small kana, the long-vowel mark), never at its end (opening marks). */
const NO_START = /^[、。，．！？」』）〕】ーぁぃぅぇぉっゃゅょァィゥェォッャュョ]/u;
const NO_END = /[「『（〔【]$/u;

/** TV-08's cap for a line: the characters that fit its column at the room's lyric size (which grows the lyrics only).
 *  The TV has one text size (#5857), so the column is always the 54 rem lyric box, less the line's label. */
export function rowCap(label: RowLabel, look = 1): number {
	const cap = label === 'mark' ? MARK_ROW_MAX_CHARS : label === 'chip' ? DUET_ROW_MAX_CHARS : ROW_MAX_CHARS;
	return Math.floor(cap / look + 1e-9);
}
/** A line's label, as LyricRow draws it: with `marks` (T-04) a part line's voice mark and a Both line's chip; without
 *  (T-14's words) a chip on every part line. */
const labelOf = (part: LinePart, marks: boolean): RowLabel =>
	!part ? 'none' : marks && part !== 'both' ? 'mark' : 'chip';
/** #3611: how long a pair holds its end past the row's last word. The check that sees the row done cancels it, up to
 *  a check later, in the frame of the line change; a pair that ended on its own first dropped its layer and repainted
 *  the row between lines. Bounded, so a pair no check reaches still ends (TV-73: nothing lingers). */
export const HOLD_SEC = 0.5;
/** TV-22: drift below this is left alone. */
export const DRIFT_MS = 50;
/** #4331: a resync (each room update) leaves a wipe within a frame of the clock where it is. */
export const FRAME_MS = 17;
/** #4331: a wipe this far off or more is a seek, and jumps; a nearer one eases to the clock (`easeRate`). */
export const JUMP_MS = 250;
/** #4331: an eased wipe closes its gap over this long, so it gains or loses under a frame per frame. */
export const EASE_MS = 300;
/** TV-22: how often the loop reads the clock (read-only, never per word). */
export const CHECK_FPS = 10;
/** TVS-44's mark: navigation start to the page's first lit wipe playing (a `performance` mark, once per page). */
export const LYRIC_READY_MARK = 'enc:first-lyric';
let marked = false;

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

/** A unit a line is cut at; `joins` when it runs straight on into the next, as a piece of a unit too wide for a row. */
type Unit = LyricWord & { joins?: true };
const gapAfter = (words: readonly Unit[], i: number) => (words[i]!.joins ? '' : wordGap(words, i));

// Made on the first unit too wide for a row, not at load: ICU's break data costs a TV's boot (#3922).
let wordSegments: Intl.Segmenter | undefined;
let graphemes: Intl.Segmenter | undefined;

/** #5655: a unit wider than a row (unspaced Thai, a long word) in pieces a row can hold: its words (`Intl.Segmenter`,
 *  Thai by its dictionary), and a word still too wide in graphemes. Each piece takes its share of the unit's time by
 *  letters and runs on into the next, so the text reads as before. */
function piecesOf(w: LyricWord, max: number): Unit[] {
	if (widthOf(w.word) <= max) return [w];
	wordSegments ??= new Intl.Segmenter(undefined, { granularity: 'word' });
	graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
	const parts = [...wordSegments.segment(w.word)].flatMap(({ segment }) =>
		widthOf(segment) <= max ? [segment] : [...graphemes!.segment(segment)].map((g) => g.segment)
	);
	const letters = (s: string) => [...s].length;
	const total = letters(w.word);
	let at = 0;
	return parts.map((word, i) => {
		const start = w.start + ((w.end - w.start) * at) / total;
		at += letters(word);
		const end = w.start + ((w.end - w.start) * at) / total;
		return i < parts.length - 1 ? { word, start, end, joins: true } : { word, start, end };
	});
}

/** #5656: a line's words in parts at its text's own line breaks (an authored caption cue's lines), each part cut into
 *  rows of its own. A break is placed by the letters before it, so a line whose words don't spell its text stays one
 *  part. */
function partsAtBreaks(text: string, words: LyricWord[]): LyricWord[][] {
	const letters = (s: string) => [...s.replace(/\s/g, '')].length;
	const lines = text.split('\n').filter((s) => s.trim());
	if (lines.length < 2) return [words];
	const ends = lines.slice(0, -1).map((_, i) => letters(lines.slice(0, i + 1).join('')));
	const parts: LyricWord[][] = [[]];
	let seen = 0;
	for (const w of words) {
		if (seen === ends[parts.length - 1]) parts.push([]);
		parts.at(-1)!.push(w);
		seen += letters(w.word);
	}
	return seen === letters(text) && parts.length === lines.length ? parts : [words];
}

/** The first cut of a too-long line: the word boundary nearest `share` of its text by width whose first row fits
 *  `max` (any, when its first unit alone is wider), and one that leaves no closing mark or small kana starting a row or
 *  opening mark ending one when there is one. */
function splitAt(words: readonly Unit[], share: number, max: number): number {
	const text = words.map((w, i) => w.word + gapAfter(words, i));
	const total = widthOf(text.join('').trimEnd());
	let at = 0;
	let best = [0, Infinity];
	let allowed = [0, Infinity];
	for (let i = 0; i < words.length - 1; i++) {
		at += widthOf(text[i]!);
		const over = at - widthOf(text[i]!.slice(words[i]!.word.length)) > max;
		const gap = Math.abs(total * share - at) + (over ? total : 0);
		if (gap < best[1]!) best = [i + 1, gap];
		const ok = !NO_START.test(words[i + 1]!.word) && !NO_END.test(words[i]!.word);
		if (ok && gap < allowed[1]!) allowed = [i + 1, gap];
	}
	return allowed[1] === Infinity ? best[0]! : allowed[0]!;
}

function rowOf(words: readonly Unit[]): { text: string; timing: RowTiming } {
	let text = '';
	const timed = words.map((w, i) => {
		const from = text.length;
		text += w.word;
		const to = text.length;
		if (i < words.length - 1) text += gapAfter(words, i);
		return { start: w.start, end: w.end, from, to };
	});
	return { text, timing: { start: timed[0]!.start, end: timed.at(-1)!.end, words: timed } };
}

/** TV-08: one row, or as many as a line over `max` width units (`widthOf`) needs, cut evenly by width: two split near
 *  the middle, three near each third (#5641: a row the stage had to wrap lit all its visual lines at once). */
export function splitRows(words: readonly LyricWord[], max = ROW_MAX_CHARS): { text: string; timing: RowTiming }[] {
	return cutRows(
		words.flatMap((w) => piecesOf(w, max)),
		max,
		0
	);
}
/** `n` rows at least: the rest of a line keeps the count its first cut was made for. A cut drops the gap at it, so
 *  `rows` rows hold `rows × (max + 1) − 1` units; a row that still comes out wider is cut again. */
function cutRows(words: readonly Unit[], max: number, n: number): { text: string; timing: RowTiming }[] {
	const text = words.map((w, i) => w.word + gapAfter(words, i)).join('');
	const width = widthOf(text.trimEnd());
	const rows = Math.max(n, Math.ceil((width + 1) / (max + 1)));
	if (rows < 2 || words.length < 2) return [rowOf(words)];
	const at = splitAt(words, 1 / rows, max);
	return [rowOf(words.slice(0, at)), ...cutRows(words.slice(at), max, rows - 1)];
}

const timed = (w: LyricWord) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start;

/** `row`'s index for a line's reading (#5492): lit with the line from its start to its end, like a one-row line. */
export const READING = -1;

/** The reading's wipe row: each word with a slice of it, at that word's time. None without slices (the reading then
 *  stays still: a fill out of step with the words is worse than none). */
export function readingRow(line: LyricLine): RowTiming | undefined {
	const r = line.readings;
	if (!r || !line.romanization) return undefined;
	const words = line.words.flatMap((w, i) => {
		const [from, to] = r[i] ?? [0, 0];
		return timed(w) && to > from ? [{ start: w.start, end: w.end, from, to }] : [];
	});
	return words.length ? { start: words[0]!.start, end: words.at(-1)!.end, words } : undefined;
}

const PARTS = new Set(['a', 'b', 'both']);

/** TV-24: each line's part, as `parts()` reads it: the document's own when it carries any (a line without one
 *  is unattributed, #4878), else party.js's pattern. A solo has no duet lines. */
function partsOf(doc: LyricsDoc, duet: boolean): LinePart[] {
	if (!duet) return doc.lines.map(() => null);
	const mine = (l: LyricsDoc['lines'][number]) => PARTS.has(l.part ?? '');
	if (!doc.lines.some(mine)) return doc.lines.map((_, i) => DEFAULT_PARTS[i % DEFAULT_PARTS.length]!);
	return doc.lines.map((l) => (mine(l) ? (l.part as LinePart) : null));
}

/** TV-79's units of a spaced word: one per character where two characters join with no gap (`wordGap`: Han, kana,
 *  full-width punctuation), so the text reads as written and a CJK row can split. Hangul splits at its spaces (DL-BLD-183). */
function unitsOf(word: string): string[] {
	const units: string[] = [];
	for (const c of word) {
		const last = units.at(-1);
		if (last === undefined || wordGap([{ word: last }, { word: c }], 0) === '') units.push(c);
		else units[units.length - 1] = last + c;
	}
	return units;
}

/** A line-timed line's words (the worker's line-sync rung has no word times): its units (TV-79), timed by their
 *  letters across the line's span, so the wipe sweeps the line evenly, as the phone's one-span fill does. */
function sweptWords(text: string, [start, end]: [number, number]): LyricWord[] {
	const words = text.split(/\s+/).filter(Boolean).flatMap(unitsOf);
	// Code points, as `widthOf` counts: a character outside the BMP is one letter, not two.
	const letters = (w: string) => [...w].length;
	const total = words.reduce((n, w) => n + letters(w), 0);
	let at = 0;
	return words.map((word) => {
		const from = start + ((end - start) * at) / total;
		at += letters(word);
		return { word, start: from, end: start + ((end - start) * at) / total };
	});
}

/** The built lines of a song: timed lines only, in order. A line with no timed words but its own span (line timing,
 *  #5514) is swept across that span; one with no time at all can't be sung along. Rows split at `rowCap` for the
 *  room's lyric size and the line's label (`marks`: T-04's voice marks), so they still fit the column. */
export function buildLines(doc: LyricsDoc, duet: boolean, o: { look?: number; marks?: boolean } = {}): BuiltLine[] {
	const part = partsOf(doc, duet);
	return doc.lines.flatMap((line, i) => {
		const kept = line.words.filter(timed);
		const bounds = lineBounds(line);
		const swept = !kept.length && !!bounds && bounds[1] > bounds[0];
		const words = swept ? sweptWords(line.text, bounds) : kept;
		if (!words.length || !bounds) return [];
		const cap = rowCap(labelOf(part[i] ?? null, !!o.marks), o.look);
		const rows = partsAtBreaks(line.text, words).flatMap((p) => splitRows(p, cap));
		// A swept line's reading sweeps the same span whole, in step with the line.
		const [start, end] = bounds;
		const readingTiming =
			swept && line.romanization
				? { start, end, words: [{ start, end, from: 0, to: line.romanization.length }] }
				: readingRow(line);
		return [
			{
				id: `l${i}`,
				rows: rows.map((r) => r.text) as BuiltLine['rows'],
				part: part[i] ?? null,
				start: bounds[0],
				end: Math.max(bounds[1], rows.at(-1)!.timing.end),
				timing: rows.map((r) => r.timing),
				...(line.romanization && { reading: line.romanization }),
				...(readingTiming && { readingTiming }),
				...(line.translation && { english: line.translation })
			}
		];
	});
}

/** A lyrics fix's lines, with each line equal to the one on stage kept as that same object, so its row stays as it is.
 *  The line being sung (`lit`'s id) is kept while its words are, even with new times: a fix re-times the whole song,
 *  and the lit row is the only one holding a wipe, which a new object would re-make. The engine gives it the new times
 *  once it is no longer sung (#3779). */
export function keepSame(prev: readonly BuiltLine[], next: BuiltLine[], lit?: string): BuiltLine[] {
	const was = new Map(prev.map((l) => [l.id, l]));
	const words = (l: BuiltLine) => JSON.stringify([l.rows, l.part, l.reading, l.english]);
	return next.map((l) => {
		const old = was.get(l.id);
		if (!old) return l;
		const same = JSON.stringify(old) === JSON.stringify(l) || (l.id === lit && words(old) === words(l));
		return same ? old : l;
	});
}

/** The line being sung at `pos`, else the next one to sing (a sung line moves up the moment it ends, so its last
 *  row is never shown sung and then unsung), else the last line once the song's lines are done. A line holds the view
 *  to its end. A line mostly sung over by the line before it and the one after (an ad-lib between two lead lines) is
 *  passed over, so the view moves once per lead line instead of twice (#6131). */
export function lineAt(lines: readonly Pick<BuiltLine, 'start' | 'end'>[], pos: number): number {
	let at = 0;
	while (at < lines.length) {
		if (pos < lines[at]!.end!) return at;
		let next = at + 1;
		while (next + 1 < lines.length && underneath(lines[next]!, lines[at]!, lines[next + 1]!)) next++;
		at = next;
	}
	return Math.max(0, lines.length - 1);
}

type Span = Pick<BuiltLine, 'start' | 'end'>;
const overlap = (a: Span, b: Span) => Math.max(0, Math.min(a.end!, b.end!) - Math.max(a.start!, b.start!));

/** Whether more than half of `line` is sung while `before` or `after` is. */
function underneath(line: Span, before: Span, after: Span): boolean {
	const both = { start: Math.max(before.start!, after.start!), end: Math.min(before.end!, after.end!) };
	const covered = overlap(line, before) + overlap(line, after) - (both.end > both.start ? overlap(line, both) : 0);
	return covered * 2 > line.end! - line.start!;
}

/** TV-25: whole seconds until the next line starts, or null while one is being sung or none is left. Past the last
 *  line, an outro of 8 s or more to the song's end (`durationSec`; 0, none known) counts to that end (DL-BLD-197). */
export function instrumentalSec(
	lines: readonly Pick<BuiltLine, 'start' | 'end'>[],
	pos: number,
	durationSec = 0
): number | null {
	if (lines.some((l) => pos >= l.start! && pos < l.end!)) return null;
	const next = lines.find((l) => l.start! > pos);
	if (next) return Math.ceil(next.start! - pos);
	const outro = gapsOf(lines, durationSec).at(-1);
	return outro?.next === lines.length && pos >= outro.from && pos < durationSec ? Math.ceil(durationSec - pos) : null;
}

// T-04 §5's Instrumental rule, shared with the phones and the server's Skip a break (#5676).
export { INSTRUMENTAL_GAP_SEC, longGap } from '../../lyric-gaps';

/** #4331: the rate that brings a wipe `animMs` to the clock's `clockMs` over `EASE_MS`, in place of a jump: under
 *  `JUMP_MS` off, it moves under 14 ms a frame more or less than the clock. 1 once it is within a few ms. Checks
 *  landing `gapMs` apart, past `EASE_MS` (a jank), spread it over that gap, so one rate never runs past the clock. */
export function easeRate(animMs: number, clockMs: number, gapMs = 0): number {
	const off = clockMs - animMs;
	return Math.abs(off) < 4 ? 1 : 1 + off / Math.max(EASE_MS, gapMs);
}

/** A word's left and right edge in its row, in px from the row's left. */
export interface WordEdge {
	left: number;
	right: number;
}

/** TV-21: the wipe's keyframes for one row of `width` px: the clip reaches each word's left edge at its start and
 *  its right edge at its end, as offsets of the row's span; the fill holds still by the mirror. `hold` seconds past
 *  the last word, the row stays fully wiped (the offsets are then of the span and the hold).
 *  In % of the row, not px (#3678): a row is measured one line ahead at the dim size and wiped at the current line's
 *  bigger one, and a word's share of its row is the same at both. In px the clip started a third of the row in and ran
 *  at two thirds of the words' pace. */
export function rowKeyframes(
	row: RowTiming,
	edges: readonly WordEdge[],
	width: number,
	hold = 0
): { wipe: Keyframe[]; fill: Keyframe[] } {
	const span = Math.max(row.end - row.start, 0.001);
	const scale = span / (span + Math.max(hold, 0));
	const at = (t: number) => Math.min(1, Math.max(0, (t - row.start) / span)) * scale;
	const points: [number, number][] = [[0, 0]];
	row.words.forEach((w, i) => {
		const e = edges[i] ?? { left: 0, right: 0 };
		points.push([at(w.start), e.left], [at(w.end), e.right]);
	});
	if (scale < 1) points.push([scale, width]);
	points.push([1, width]);
	// Offsets must never go back; an edge never moves the clip backwards either.
	let o = 0;
	let x = 0;
	const steps = points.map(([offset, px]) => [(o = Math.max(o, offset)), (x = Math.max(x, px))] as const);
	// The uncovered share of the row, as a % shift: -100% hides it all, 0 shows it all.
	const left = (px: number) => +((Math.min(px, width) / Math.max(width, 0.001) - 1) * 100).toFixed(3) || 0;
	return {
		wipe: steps.map(([offset, px]) => ({ offset, transform: `translateX(${left(px)}%)` })),
		fill: steps.map(([offset, px]) => ({ offset, transform: `translateX(${-left(px) || 0}%)` }))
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

/** One row as the engine holds it: measured once when it mounts (one line ahead), and its clip-and-mirror pair
 *  (TV-21) only while the row is lit: created, played, paused and cancelled together. */
interface Pair {
	line: BuiltLine;
	row: RowTiming;
	/** Its index in the line: the first row rests sung by its own style, a later one unsung (LyricRow's CSS); `READING`
	 *  for the reading, which rests unsung. */
	index: number;
	make: () => [Animation, Animation];
	anims: [Animation, Animation] | null;
	/** Playing now. */
	running: boolean;
	/** The wipe and the fill, which a held pair leaves where it stopped as inline style (`still`). */
	els: [HTMLElement, HTMLElement];
	/** Held (`hold`): no animation, the row drawn where it stopped by inline style. */
	still: boolean;
	/** #4331: running off 1 to ease back to the clock (`sync`). */
	easing: boolean;
	/** #5641: a later row past its turn on the current line, resting sung (`data-sung`), as a middle row of three must. */
	sung: boolean;
}

export interface RowParts {
	wipe: HTMLElement;
	fill: HTMLElement;
	/** The row's base text node, measured once. */
	text: Text;
}

/** The engine for one song on one stage. `onLine` hears the current line change, at most once per line; `onCount`
 *  hears the instrumental countdown change, at most once a second; `onLines` hears the lines change after a `swap`
 *  (the line a fix kept taking its new times). All are called from a task just after the check that saw the change,
 *  never inside its animation frame. */
export function createLyricsEngine(o: {
	clock: SongClock;
	lines: readonly BuiltLine[];
	onLine: (index: number) => void;
	onCount: (sec: number | null) => void;
	onLines?: (lines: readonly BuiltLine[]) => void;
	/** The song's length, for its outro's count (DL-BLD-197); without it no outro is found. */
	durationSec?: number;
	/** Runs at the start of every check, inside its frame: T-14's re-anchor and drift watch ride the engine's one
	 *  10 fps callback rather than a second one (#3801). Reads only. */
	onCheck?: () => void;
}) {
	const pairs = new Set<Pair>();
	let lines = o.lines;
	// A fix whose sung line `keepSame` left on its old times, and that line's id. Left there, the line keeps them all
	// turn: a restart or seek back sings it, and moves on from it, a whole offset off the other lines (#3779).
	let held: { next: BuiltLine[]; id: string } | null = null;
	let current = -1;
	let count: number | null = null;
	let running: boolean | null = null;
	// TVS-38: the stage's answer to a new line (a row mounted one line ahead and measured, the stack fitted again) is
	// layout, so the engine reports from a task of its own, never from inside the frame its check runs in.
	const pending = new Set<ReturnType<typeof setTimeout>>();
	const later = (fn: () => void) => {
		const t = setTimeout(() => {
			pending.delete(t);
			fn();
		});
		pending.add(t);
	};
	// A mounted row is measured after the frame's layout (#3603): a new observer reports once, after layout and before
	// paint, so the measure's reads find layout done. A task after the mount could run before that frame and force it.
	// Without an observer (the unit tests' DOM), a task after the mount.
	const watching = new Set<ResizeObserver>();
	const afterLayout = (box: Element, fn: () => void): (() => void) => {
		if (typeof ResizeObserver !== 'function') {
			later(fn);
			return () => {};
		}
		const ro = new ResizeObserver(() => {
			off();
			fn();
		});
		const off = () => {
			ro.disconnect();
			watching.delete(ro);
		};
		watching.add(ro);
		ro.observe(box);
		return off;
	};

	/** Where a row's animations should be now: ms since the row's start. */
	const rowMs = (p: Pair, pos: number) => (pos - p.row.start) * 1000;

	const rate = (p: Pair, r: number) => {
		for (const a of p.anims!) a.playbackRate = r;
		p.easing = r !== 1;
	};

	/** Puts a pair on the clock. `place` (a new pair, or one the clock stopped) is set where the clock is. A running one
	 *  never jumps for a resync or drift (#4331): within a frame it is left alone, under `JUMP_MS` it eases back, and
	 *  only a seek's gap jumps it. */
	function sync(p: Pair, pos: number, place: boolean, resync: boolean): void {
		if (!p.anims) return;
		// Past its last word a row holds at its end, wiped through (`arm`).
		const want = Math.min(rowMs(p, pos), (p.row.end - p.row.start) * 1000);
		const [wipe, fill] = p.anims;
		const have = Number(wipe.currentTime ?? 0);
		if (!place && !resync) noteDrift(have - want);
		const off = Math.abs(have - want);
		if (place || off >= JUMP_MS) {
			if (p.easing) rate(p, 1);
			wipe.currentTime = fill.currentTime = want;
		} else if (p.easing || off > (resync ? FRAME_MS : DRIFT_MS)) rate(p, easeRate(have, want, gap));
	}

	// The time between the last two checks: the next one is taken to land as far off (`easeRate`).
	let lastCheck: number | null = null;
	let gap = 0;
	function check(): void {
		o.onCheck?.();
		const t = performance.now();
		gap = lastCheck === null ? 0 : t - lastCheck;
		lastCheck = t;
		const pos = o.clock.songSec();
		// The kept line takes the fix's times once the stage has left it and the fix's own times put the clock off it
		// too: a fix that moves it later would otherwise light it again, its wipe re-made mid-line, on the next check.
		let retimed = false;
		const was = lineAt(lines, pos);
		if (held && lines[was]?.id !== held.id) {
			const next = keepSame(lines, held.next, lines[was]?.id);
			if (next[lineAt(next, pos)]?.id !== held.id) {
				lines = next;
				held = null;
				retimed = true;
			}
		}
		const left = instrumentalSec(lines, pos, o.durationSec);
		// In the outro no line is left to sing: the stage's current line is past the last (DL-BLD-197). At the song's end
		// the countdown is over and the outro still holds; it used to light the last line again until T-03 (#6086).
		const over = !!o.durationSec && pos >= o.durationSec && current === lines.length;
		const outro = (left !== null || over) && !lines.some((l) => l.start! > pos);
		const at = outro ? lines.length : retimed ? lineAt(lines, pos) : was;
		const moved = at !== current;
		if (moved) current = at;
		if (left !== count) {
			count = left;
			later(() => o.onCount(left));
		}
		const playing = o.clock.playing;
		const changed = playing !== running || moved;
		running = playing;
		// The line moved on: its pairs go in the task that moves the rows, never a frame before it, when a later row
		// would rest unlit while its line is still the sung one (#3678).
		const drop: (() => void)[] = [];
		for (const p of pairs) arm(p, pos, changed, drop);
		if (resting) for (const p of pairs) still(p);
		// A retime reaches the stage in the task that moves the rows, or in a task of its own when no line moved.
		const now = lines;
		if (moved) later(() => (drop.forEach((f) => f()), retimed && o.onLines?.(now), o.onLine(at)));
		else {
			drop.forEach((f) => f());
			if (retimed) later(() => o.onLines?.(now));
		}
	}

	/** Only a lit row has a pair, so one wipe holds a compositor layer at a time (T-04 §8, TVS-28; a paused animation
	 *  still holds one): the current line's first row from the moment the line is current, a later row from a check
	 *  before its first word, each to its last. Out of its time the pair is cancelled and the row rests by its own
	 *  style. Made, it is played or paused only when the clock's run flips, never per check. */
	function arm(p: Pair, pos: number, changed: boolean, drop: (() => void)[]): void {
		if (p.still) {
			// A held row goes back to its own style, or to a pair made again, the moment the engine looks at it again.
			for (const el of p.els) el.style.removeProperty('transform');
			p.still = false;
		}
		const lead = 1 / CHECK_FPS;
		// A row hands over to the next one the moment that one is lit, even before its own last word ends (a gap under
		// one check), so the same check that makes the next pair drops this one: never two wipes (DL-BLD-72). A line's
		// last row stays lit to the line's end, when the line moves on: a later row rests unlit by its own style (#3678).
		// The reading's pair is the line's second wipe (T-04 §8, DL-BLD-200): lit the whole line, as its first row is.
		const next = p.index === READING ? undefined : p.line.timing?.[p.index + 1];
		const until = next ? Math.min(p.row.end, next.start - lead) : Math.max(p.line.end ?? 0, p.row.end);
		const cur = lines.indexOf(p.line) === current;
		const lit = cur && (p.index <= 0 || pos >= p.row.start - lead) && pos < until;
		const sung = p.index > 0 && cur && pos >= until;
		// Its rest sung ends with its pairs, in the task that moves the rows: a frame before, it would flash unsung.
		const row = p.els[0].parentElement;
		if (sung !== p.sung && row) {
			if (sung) row.setAttribute('data-sung', '');
			else drop.push(() => p.sung || row.removeAttribute('data-sung'));
		}
		p.sung = sung;
		if (!lit) {
			if (p.anims) for (const a of p.anims) drop.push(() => a.cancel());
			p.anims = null;
			p.running = false;
			p.easing = false;
			return;
		}
		const made = !p.anims;
		p.anims ??= p.make();
		// Past its last word, it holds there paused, wiped through, however long the line still has.
		const run = o.clock.playing && pos < p.row.end;
		const flip = made || changed || run !== p.running;
		if (flip) for (const a of p.anims) a[run ? 'play' : 'pause']();
		p.running = run;
		// A stopped pair is placed exactly: there is no motion to ease it with.
		sync(p, pos, made || (!run && (flip || p.easing)), flip);
		// TVS-44: the page's first lit wipe playing, once, as a mark the perf and first-lyric checks read.
		if (run && !marked) {
			marked = true;
			globalThis.performance?.mark?.(LYRIC_READY_MARK);
		}
	}

	/** #3800: a paused animation still holds a compositor layer (and promotes what overlaps it), so a held lit pair is
	 *  written into the rows' inline style where it stopped and cancelled. `arm` makes it again on the resume. */
	function still(p: Pair): void {
		if (!p.anims || p.anims.some((a) => typeof a.commitStyles !== 'function')) return;
		for (const a of p.anims) a.pause();
		try {
			for (const a of p.anims) a.commitStyles();
		} catch {
			// A row not rendered (display: none) can't commit: it keeps its paused pair instead.
			for (const el of p.els) el.style.removeProperty('transform');
			return;
		}
		for (const a of p.anims) a.cancel();
		p.anims = null;
		p.running = false;
		p.easing = false;
		p.still = true;
	}

	// While paused (`hold`) nothing on the stage moves, so the check stops: no frame callback, no layer (T-06, #3800).
	let resting = false;
	let stop = onFrame(check, { fps: CHECK_FPS });

	return {
		/** LyricRow, as it mounts a row one line ahead: measure it once and keep its keyframes; its pair is made when
		 *  the row is lit. The measuring waits for the frame's layout (TVS-38, #3603): the task that mounted the row
		 *  lays out nothing, and the measure reads layout already done. */
		row(line: BuiltLine, index: number, el: RowParts): () => void {
			const timing = index === READING ? line.readingTiming : line.timing?.[index];
			if (!timing) return () => {};
			if (index !== READING) probe.lyricRenders++;
			let pair: Pair | null = null;
			let gone = false;
			// The wipe, not the text's inline box: an observer never reports an inline box. It covers the row, so a row the
			// fit hides is measured once it shows. The fit is an observer too: one that hid this line (a tall next line)
			// in the same frame left it unrendered, and its edges would read 0 (#5641), so it waits to show again.
			const measure = () => {
				if (gone) return;
				if (typeof ResizeObserver === 'function' && el.wipe.getClientRects?.().length === 0)
					return void (unwatch = afterLayout(el.wipe, measure));
				const width = el.text.parentElement?.getBoundingClientRect().width ?? 0;
				const kf = rowKeyframes(timing, measureEdges(el.text, timing), width, HOLD_SEC);
				// `backwards` holds the start until its first word; never `forwards`, so no layer lingers (TV-73). The
				// end is held `HOLD_SEC` instead, for the check to cancel it with the line change (#3611).
				const opts: KeyframeAnimationOptions = {
					duration: (Math.max(timing.end - timing.start, 0.001) + HOLD_SEC) * 1000,
					easing: 'linear',
					fill: 'backwards'
				};
				const make = (): [Animation, Animation] => [el.wipe.animate(kf.wipe, opts), el.fill.animate(kf.fill, opts)];
				pair = {
					line,
					row: timing,
					index,
					make,
					anims: null,
					running: false,
					els: [el.wipe, el.fill],
					still: false,
					easing: false,
					sung: false
				};
				pairs.add(pair);
				// Not yet lit, it has no pair to drop.
				arm(pair, o.clock.songSec(), true, []);
				if (resting) still(pair);
			};
			let unwatch = afterLayout(el.wipe, measure);
			return () => {
				gone = true;
				unwatch();
				if (!pair) return;
				pairs.delete(pair);
				if (pair.anims) for (const a of pair.anims) a.cancel();
			};
		},
		/** A lyrics fix for this song (#2154): takes its lines through `keepSame` and returns them for the stage to show,
		 *  so the row being sung keeps its pair and only a rewritten row is measured and armed again. */
		swap(next: BuiltLine[]): readonly BuiltLine[] {
			const lit = lines[current]?.id;
			lines = keepSame(lines, next, lit);
			const kept = lines.find((l) => l.id === lit);
			const fresh = next.find((l) => l.id === lit);
			held = kept && fresh && JSON.stringify(kept) !== JSON.stringify(fresh) ? { next, id: lit! } : null;
			check();
			return lines;
		},
		/** TV-22: a seek or a key change (and so each room update): every pair goes back to the clock, a seek's at once and
		 *  a near one eased (#4331). */
		resync(): void {
			running = null;
			check();
		},
		/** T-06: the song paused (`true`) or resumed. Held, the engine stops its check and leaves the lit row drawn where
		 *  it stopped; a seek or a fix while held still checks once (`resync`, `swap`). */
		hold(on: boolean): void {
			if (on === resting) return;
			resting = on;
			running = null;
			// A pause is no gap between checks: the first check after the resume eases over EASE_MS, not the pause.
			lastCheck = null;
			if (on) stop();
			else stop = onFrame(check, { fps: CHECK_FPS });
			check();
		},
		destroy(): void {
			stop();
			for (const t of pending) clearTimeout(t);
			pending.clear();
			for (const ro of watching) ro.disconnect();
			watching.clear();
			for (const p of pairs) if (p.anims) for (const a of p.anims) a.cancel();
			pairs.clear();
		}
	};
}

export type LyricsEngine = ReturnType<typeof createLyricsEngine>;
