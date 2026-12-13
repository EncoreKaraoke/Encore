// ENC-TVF-010 (04 §4.2, TV-08, TV-20..25): the new TV's lyric engine. `buildLines` turns a LyricsDoc into C11's built
// lines once per song: rows split past 38 characters (31 in a duet), each word's time and place in its row, the duet
// part. The engine
// gives each row of a line one clip-and-mirror WAAPI pair (TV-21), built when LyricRow mounts it one line ahead, and
// lets the song clock drive them: a 10 fps read of the clock moves the current line at most once per line (TV-23) and
// corrects an animation only past 50 ms of drift (TV-22). Nothing runs per word. See docs/FRONTEND.md#the-tvs-lyric-engine-tvf-010.
import { DEFAULT_PARTS } from '$lib/party/derive';
import { onFrame } from '../frame';
import { noteDrift, probe } from '../debug';
import type { createClock } from '../clock';
import { lineBounds, wordGap, type LyricLine, type LyricsDoc, type LyricWord } from '../lyrics';
import type { BuiltLine, LinePart } from './types';

/** TV-08: a longer line splits into two rows at build. The owner's ruling (#3590) moves 04's 28 to about two thirds of
 *  the screen: the sign face runs about 18 px a character at the 48 px lyric size, so 38 is about 680 of the 960, inside
 *  T-04's 698 px column. At 28 a split line's rows ran about a third of the screen. Both are at the default look and
 *  the TV's own root size; `rowCap` follows the column at a bigger one. */
export const ROW_MAX_CHARS = 38;
/** A duet line's chip takes 125 px of the column (573 px left), so its rows split sooner. */
export const DUET_ROW_MAX_CHARS = 31;

/** T-04's lyric column in rem is the 60 rem viewport over the font scale, less 6 rem of safe insets and the cheer
 *  lane's 9.375 rem and its 1 rem gap: 43.625 rem (698 px) at ×1. A duet line also loses its chip's 7.8125 rem. */
const AROUND_REM = 16.375;
const CHIP_REM = 7.8125;

/** TV-08's cap for a line: the characters that fit its column at this font scale (a bigger root narrows the column
 *  in px and widens each letter) and the room's lyric size (which grows the lyrics only). The scale is rounded to
 *  0.01, since the computed root size is: 1366 × 768 reads 1.000001 and would cost a character. */
export function rowCap(duet: boolean, fontScale = 1, look = 1): number {
	const fs = Math.round(fontScale * 100) / 100 || 1;
	const chip = duet ? CHIP_REM : 0;
	const column = (60 / fs - AROUND_REM - chip) / (60 - AROUND_REM - chip);
	return Math.floor(((duet ? DUET_ROW_MAX_CHARS : ROW_MAX_CHARS) * column) / look + 1e-9);
}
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

/** TV-08: one row, or two split near the middle when the line is over `max` characters. */
export function splitRows(words: readonly LyricWord[], max = ROW_MAX_CHARS): { text: string; timing: RowTiming }[] {
	const text = words.map((w, i) => w.word + wordGap(words, i)).join('');
	if (text.trimEnd().length <= max || words.length < 2) return [rowOf(words)];
	const at = splitAt(words);
	return [rowOf(words.slice(0, at)), rowOf(words.slice(at))];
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

/** A line-timed line's words (the worker's line-sync rung has no word times): its text's words, timed by their
 *  letters across the line's span, so the wipe sweeps the line evenly, as the phone's one-span fill does. */
function sweptWords(text: string, [start, end]: [number, number]): LyricWord[] {
	const words = text.split(/\s+/).filter(Boolean);
	const total = words.reduce((n, w) => n + w.length, 0);
	let at = 0;
	return words.map((word) => {
		const from = start + ((end - start) * at) / total;
		at += word.length;
		return { word, start: from, end: start + ((end - start) * at) / total };
	});
}

/** The built lines of a song: timed lines only, in order. A line with no timed words but its own span (line timing,
 *  #5514) is swept across that span; one with no time at all can't be sung along. Rows split at `rowCap` for the TV's
 *  font scale and the room's lyric size, so they still fit the column. */
export function buildLines(doc: LyricsDoc, duet: boolean, o: { fontScale?: number; look?: number } = {}): BuiltLine[] {
	const part = partsOf(doc, duet);
	return doc.lines.flatMap((line, i) => {
		const kept = line.words.filter(timed);
		const bounds = lineBounds(line);
		const swept = !kept.length && !!bounds && bounds[1] > bounds[0];
		const words = swept ? sweptWords(line.text, bounds) : kept;
		if (!words.length || !bounds) return [];
		const rows = splitRows(words, rowCap(!!part[i], o.fontScale, o.look));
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
 *  row is never shown sung and then unsung), else the last line once the song's lines are done. */
export function lineAt(lines: readonly Pick<BuiltLine, 'start' | 'end'>[], pos: number): number {
	const at = lines.findIndex((l) => pos < l.end!);
	return at === -1 ? Math.max(0, lines.length - 1) : at;
}

/** TV-25: whole seconds until the next line starts, or null while one is being sung or none is left. */
export function instrumentalSec(lines: readonly Pick<BuiltLine, 'start' | 'end'>[], pos: number): number | null {
	if (lines.some((l) => pos >= l.start! && pos < l.end!)) return null;
	const next = lines.find((l) => l.start! > pos);
	return next ? Math.ceil(next.start! - pos) : null;
}

/** T-04 §5: a gap this long in the lyric doc is Instrumental, with its countdown. */
export const INSTRUMENTAL_GAP_SEC = 8;

/** Is the gap before line `next` (from the line before it, or the song's start) an instrumental one (#5004)? */
export function longGap(lines: readonly Pick<BuiltLine, 'start' | 'end'>[], next: number): boolean {
	const line = lines[next];
	if (!line) return false;
	return line.start! - (lines[next - 1]?.end ?? 0) >= INSTRUMENTAL_GAP_SEC;
}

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

/** #5641: where a wrapped text node's visual lines start, as offsets into it (none when it sits on one line): each
 *  character that is not a space and sits on a lower line than the one before it. Read only after layout. */
export function breaksOf(text: Text): number[] {
	const range = document.createRange();
	range.selectNodeContents(text);
	if (range.getClientRects().length < 2) return [];
	const at: number[] = [];
	const s = text.data;
	let top: number | null = null;
	for (let i = 0; i < s.length;) {
		const n = s.codePointAt(i)! > 0xffff ? 2 : 1;
		if (!/\s/.test(s[i]!)) {
			range.setStart(text, i);
			range.setEnd(text, i + n);
			const r = range.getBoundingClientRect();
			if (top !== null && r.top > top + r.height / 2) at.push(i);
			top = r.top;
		}
		i += n;
	}
	return at;
}

/** #5641: the stretch `from`..`to` of a row's text as a row of its own, for one visual line of a row the fit wrapped.
 *  A word the line break cuts is shared out by its letters, so the two pieces of it sweep on in step. */
export function sliceRow(row: RowTiming, from: number, to: number): RowTiming {
	const words = row.words.flatMap((w) => {
		const a = Math.max(w.from, from);
		const b = Math.min(w.to, to);
		if (b <= a) return [];
		const at = (x: number) => w.start + ((w.end - w.start) * (x - w.from)) / Math.max(w.to - w.from, 1);
		return [{ start: at(a), end: at(b), from: a - from, to: b - from }];
	});
	return { start: words[0]?.start ?? row.start, end: words.at(-1)?.end ?? row.end, words };
}

/** A row cut at its visual line breaks (#5641): the break offsets in its text, and which piece this is. */
export interface RowPiece {
	cuts: readonly number[];
	k: number;
}

/** One row as the engine holds it: measured once when it mounts (one line ahead), and its clip-and-mirror pair
 *  (TV-21) only while the row is lit: created, played, paused and cancelled together. */
interface Pair {
	line: BuiltLine;
	row: RowTiming;
	/** Its index in the line: the first row rests sung by its own style, a later one unsung (LyricRow's CSS); `READING`
	 *  for the reading, which rests unsung. */
	index: number;
	/** Lit from the moment its line is current: the line's first row (its first piece), or the reading. */
	first: boolean;
	/** The row (or piece) after it, which takes over the wipe at its first word. */
	next?: RowTiming;
	/** #5641: a piece of a cut row rests by `data-rest` (sung once its turn is done), not by its place in the line. */
	rest: 'sung' | 'unsung' | null;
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
		const at = retimed ? lineAt(lines, pos) : was;
		const moved = at !== current;
		if (moved) current = at;
		const left = instrumentalSec(lines, pos);
		if (left !== count) {
			count = left;
			later(() => o.onCount(left));
		}
		const playing = o.clock.playing;
		const changed = playing !== running || moved;
		running = playing;
		// The line moved on: its pairs go in the task that moves the rows, never a frame before it, when a later row
		// would rest unlit while its line is still the sung one (#3678).
		const drop: Animation[] = [];
		for (const p of pairs) arm(p, pos, changed, drop);
		if (resting) for (const p of pairs) still(p);
		// A retime reaches the stage in the task that moves the rows, or in a task of its own when no line moved.
		const now = lines;
		if (moved) later(() => (drop.forEach((a) => a.cancel()), retimed && o.onLines?.(now), o.onLine(at)));
		else {
			drop.forEach((a) => a.cancel());
			if (retimed) later(() => o.onLines?.(now));
		}
	}

	/** Only a lit row has a pair, so one wipe holds a compositor layer at a time (T-04 §8, TVS-28; a paused animation
	 *  still holds one): the current line's first row from the moment the line is current, a later row from a check
	 *  before its first word, each to its last. Out of its time the pair is cancelled and the row rests by its own
	 *  style. Made, it is played or paused only when the clock's run flips, never per check. */
	function arm(p: Pair, pos: number, changed: boolean, drop: Animation[]): void {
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
		const next = p.next;
		const until = next ? Math.min(p.row.end, next.start - lead) : Math.max(p.line.end ?? 0, p.row.end);
		const lit = lines.indexOf(p.line) === current && (p.first || pos >= p.row.start - lead) && pos < until;
		if (p.rest) {
			const rest = pos >= until ? 'sung' : 'unsung';
			if (rest !== p.rest) p.els[0].parentElement?.setAttribute('data-rest', (p.rest = rest));
		}
		if (!lit) {
			if (p.anims) drop.push(...p.anims);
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
		row(line: BuiltLine, index: number, el: RowParts, piece?: RowPiece): () => void {
			const whole = index === READING ? line.readingTiming : line.timing?.[index];
			if (!whole) return () => {};
			// A piece of a cut row (#5641) is its own row: its slice of the row's words, handing over to the next piece, and
			// the row's last piece to the line's next row.
			const ends = piece && [0, ...piece.cuts, line.rows[index]!.length];
			const part = (k: number) => (ends && k < ends.length - 1 ? sliceRow(whole, ends[k]!, ends[k + 1]!) : undefined);
			const timing = (piece && part(piece.k)) || whole;
			const next = (piece && part(piece.k + 1)) || (index === READING ? undefined : line.timing?.[index + 1]);
			const first = index === READING || (index === 0 && !piece?.k);
			if (index !== READING) probe.lyricRenders++;
			let pair: Pair | null = null;
			let gone = false;
			// The wipe, not the text's inline box: an observer never reports an inline box. It covers the row, so a row the
			// fit hides is measured once it shows.
			const unwatch = afterLayout(el.wipe, () => {
				if (gone) return;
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
					first,
					next,
					rest: piece ? 'unsung' : null,
					make,
					anims: null,
					running: false,
					els: [el.wipe, el.fill],
					still: false,
					easing: false
				};
				pairs.add(pair);
				// Not yet lit, it has no pair to drop.
				arm(pair, o.clock.songSec(), true, []);
				if (resting) still(pair);
			});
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
