// ENC-TVF-010 (TV-08, TV-20..25): the lyric engine's build (rows, parts, keyframes) and its driver on a fake clock,
// a fake rAF and fake animations, so "once per line", "only past 50 ms" and "nothing per word" are counted.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { LyricLine, LyricsDoc } from '$lib/tv/lyrics';
import type { BuiltLine } from '$lib/tv/stage/types';
import { frameStats } from '$lib/tv/frame';
import {
	buildLines,
	createLyricsEngine,
	easeRate,
	instrumentalSec,
	keepSame,
	lineAt,
	longGap,
	rowCap,
	rowKeyframes,
	splitRows,
	DUET_ROW_MAX_CHARS,
	HOLD_SEC,
	MARK_ROW_MAX_CHARS,
	ROW_MAX_CHARS
} from '$lib/tv/stage/lyricsEngine';

const win = new Window({ url: 'http://localhost/tv' });
const g = globalThis as Record<string, unknown>;
const saved = {
	document: g.document,
	raf: g.requestAnimationFrame,
	caf: g.cancelAnimationFrame,
	st: g.setTimeout as typeof setTimeout,
	ct: g.clearTimeout as typeof clearTimeout
};
g.document = win.document;
afterAll(() => {
	g.document = saved.document;
	g.requestAnimationFrame = saved.raf;
	g.cancelAnimationFrame = saved.caf;
	g.setTimeout = saved.st;
	g.clearTimeout = saved.ct;
	void win.happyDOM.close();
});

let frames: ((t: number) => void)[] = [];
/** The frame chain's sleeps between checks (#3921), on the frames' clock; a 0 ms timer stays real. */
let sleeps = new Map<number, { at: number; fn: () => void }>();
let sleepId = 0;
let t = 0;
beforeEach(() => {
	frames = [];
	sleeps = new Map();
	t = 0;
	g.requestAnimationFrame = (cb: (t: number) => void) => frames.push(cb);
	g.cancelAnimationFrame = () => {};
	g.setTimeout = (fn: () => void, ms = 0) => {
		if (!(ms > 0)) return saved.st(fn, ms);
		sleeps.set(--sleepId, { at: t + ms, fn });
		return sleepId;
	};
	g.clearTimeout = (id: number) => (sleeps.has(id) ? sleeps.delete(id) : saved.ct(id));
});
/** Runs `n` frames 110 ms apart, so each one is due at the engine's 10 fps; a sleep due by then asks for it first. */
const tick = (n = 1) => {
	for (let i = 0; i < n; i++) {
		t += 110;
		for (const [id, s] of [...sleeps]) {
			if (s.at > t) continue;
			sleeps.delete(id);
			s.fn();
		}
		const run = frames;
		frames = [];
		for (const f of run) f(t);
	}
};

const line = (start: number, ...words: string[]): LyricLine => {
	const w = words.map((word, i) => ({ word, start: start + i, end: start + i + 0.8 }));
	return { start, end: w.at(-1)!.end, text: words.join(' '), words: w };
};
const doc = (...lines: LyricLine[]): LyricsDoc => ({ language: 'en', words: [], lines });

test('TV-08 (#3590, #6272): a line over 46 characters splits into two rows near the middle; 46 or fewer stays one row', () => {
	const over = line(0, 'And', 'I', 'have', 'been', 'doing', 'just', 'fine', 'tonight', 'yes', 'I', 'have');
	expect(over.text.length).toBeGreaterThan(ROW_MAX_CHARS);
	const rows = splitRows(over.words);
	expect(rows.map((r) => r.text)).toEqual(['And I have been doing just', 'fine tonight yes I have']);
	expect(rows.every((r) => r.text.length <= ROW_MAX_CHARS)).toBe(true);
	// The second row's words index into its own text, and its span starts at its first word.
	expect(rows[1]!.timing).toMatchObject({ start: 6, words: [{ from: 0, to: 4 }, { from: 5, to: 12 }, {}, {}, {}] });
	expect(splitRows(line(0, 'Coming', 'out', 'of', 'my', 'cage').words)).toHaveLength(1);
	// 46 characters, which the old column's 38 split in two: one row now, across the lyric box.
	const long = line(0, 'Every', 'light', 'in', 'the', 'room', 'is', 'on', 'you', 'now', 'my', 'dear!');
	expect(long.text).toHaveLength(ROW_MAX_CHARS);
	expect(splitRows(long.words)).toHaveLength(1);
	// One 64-letter word is cut at its letters into even rows (#5655), so no row wraps under one wipe.
	expect(splitRows(line(0, 'X'.repeat(64)).words).map((r) => r.text)).toEqual(['X'.repeat(32), 'X'.repeat(32)]);
});

test('TV-08 (#5641): a line over two caps splits into three even rows, each within the cap, each timed from its words', () => {
	const l = line(0, ...'We were dancing in the kitchen with the radio on and the windows wide open'.split(' '));
	expect(l.text.length).toBeGreaterThan(2 * 25);
	const rows = splitRows(l.words, 25);
	expect(rows.map((r) => r.text)).toEqual([
		'We were dancing in the',
		'kitchen with the radio on',
		'and the windows wide open'
	]);
	expect(rows.every((r) => r.text.length <= 25)).toBe(true);
	expect(rows.map((r) => r.timing.start)).toEqual([0, 5, 10]);
	// Built at the huge look (cap 36), the same line is three rows, not two that the stage would have to wrap.
	expect(buildLines(doc(l), false, { look: 1.25 })[0]!.rows).toHaveLength(3);
});

test('TV-08 (#5655): a unit wider than a row is cut inside it, Thai at its words, a long word at its letters', () => {
	// Unspaced Thai, as one line-timed unit: cut at Thai word boundaries, every row within the cap, the text unchanged.
	const th = 'เราร้องเพลงด้วยกันตลอดทั้งคืนจนถึงเช้าวันใหม่ที่สดใสและร้องอีกครั้ง';
	const rows = splitRows([{ word: th, start: 0, end: 8 }], 25);
	expect(rows.map((r) => r.text)).toEqual([
		'เราร้องเพลงด้วยกันตลอด',
		'ทั้งคืนจนถึงเช้าวันใหม่',
		'ที่สดใสและร้องอีกครั้ง'
	]);
	expect(rows.every((r) => [...r.text].length <= 25)).toBe(true);
	expect(rows.map((r) => r.text).join('')).toBe(th);
	// Each row is timed by its share of the unit's letters, in turn.
	expect(rows[0]!.timing.start).toBe(0);
	expect(rows.at(-1)!.timing.end).toBe(8);
	expect(rows.every((r, i) => i === 0 || r.timing.start === rows[i - 1]!.timing.end)).toBe(true);
	// A word wider than the cap is cut at its letters, and the rest of the line keeps its spaces.
	const long = splitRows(line(0, 'X'.repeat(30), 'a', 'b').words, 25).map((r) => r.text);
	expect(long).toEqual(['X'.repeat(17), `${'X'.repeat(13)} a b`]);
});

test('TV-08 (#5656): a caption cue keeps its own line break as a row break, each part still cut by width', () => {
	const cue = (text: string): LyricLine => ({ start: 0, end: 8, text, words: [] });
	// Line-timed: each cue line is its row, even where a cut by width alone would fall elsewhere.
	const text = 'We sang it loud under paper lanterns\nuntil dawn came up over the harbour';
	const halves: [string, string] = ['We sang it loud under paper lanterns', 'until dawn came up over the harbour'];
	expect(buildLines(doc(cue(text)), false)[0]!.rows).toEqual(halves);
	// Word-timed: the words after the break start its row.
	expect(buildLines(doc({ ...line(0, ...text.split(/\s+/)), text }), false)[0]!.rows).toEqual(halves);
	// A part too wide for its row is cut by width as before (cap 30 at a 1.5 scale).
	expect(buildLines(doc(cue(text)), false, { look: 1.5 })[0]!.rows).toEqual([
		'We sang it loud',
		'under paper lanterns',
		'until dawn came',
		'up over the harbour'
	]);
	// Words whose letters don't add up to the text's (a cleaned word list) keep it one part, cut by width.
	expect(buildLines(doc({ ...line(0, 'a', 'b'), text: 'a,\nb!' }), false)[0]!.rows).toEqual(['a b']);
	// A word across the break does too.
	expect(buildLines(doc({ ...line(0, 'ab', 'c'), text: 'a\nbc' }), false)[0]!.rows).toEqual(['ab c']);
});

test('TV-08 (#6272): a duet line splits past 44 characters beside its voice mark; the same line solo stays one row', () => {
	const l = line(0, ...'Every voice in the room is singing back to us'.split(' '));
	expect(l.text).toHaveLength(MARK_ROW_MAX_CHARS + 1);
	const [built] = buildLines(doc(l), true, { marks: true });
	expect(built!.part).toBe('a');
	expect(built!.rows).toEqual(['Every voice in the room', 'is singing back to us']);
	expect(buildLines(doc(l), false, { marks: true })[0]!.rows).toEqual([l.text]);
});

test("TV-08 (#6272): a Both line's chip, and T-14's chips on every part, split past 40", () => {
	const l = line(0, ...'We sang so loud under the paper lights now'.split(' '));
	expect(l.text).toHaveLength(DUET_ROW_MAX_CHARS + 2);
	// With marks an 'a' line stays one row; a Both line splits beside its chip.
	expect(buildLines(doc(l), true, { marks: true })[0]!.rows).toHaveLength(1);
	expect(buildLines(doc({ ...l, part: 'both' }), true, { marks: true })[0]!.rows).toHaveLength(2);
	// T-14's words draw a chip on an 'a' line too.
	expect(buildLines(doc(l), true)[0]!.rows).toHaveLength(2);
	// An unattributed line in a parted duet has no label: the solo cap.
	const parted = [{ ...l }, { ...line(9, 'x'), part: 'b' }];
	expect(buildLines(doc(...parted), true)[0]!.rows).toEqual([l.text]);
});

test('TV-08 (#3590, #6272): the cap is 46 solo, 44 beside a mark, 40 beside a chip, and the look divides it', () => {
	expect([rowCap('none'), rowCap('mark'), rowCap('chip')]).toEqual([46, 44, 40]);
	expect([ROW_MAX_CHARS, MARK_ROW_MAX_CHARS, DUET_ROW_MAX_CHARS]).toEqual([46, 44, 40]);
	expect(rowCap('none', 1.25)).toBe(36);
	const l = line(0, 'Every', 'light', 'in', 'the', 'room', 'is', 'on', 'you', 'now');
	expect(buildLines(doc(l), false)[0]!.rows).toEqual([l.text]);
});

test('buildLines: timed lines only, each with its span and row timings; solo lines carry no part', () => {
	const built = buildLines(doc(line(1, 'a', 'b'), { start: null, end: null, text: 'untimed', words: [] }), false);
	expect(built).toHaveLength(1);
	expect(built[0]).toMatchObject({ id: 'l0', rows: ['a b'], part: null, start: 1, end: 2.8 });
	expect(built[0]!.timing![0]!.words).toHaveLength(2);
});

test("TV-24: a duet's lines carry the document's parts, or party.js's pattern when any line has none", () => {
	const parted = [line(0, 'a'), line(2, 'b'), line(4, 'c')].map((l, i) => ({ ...l, part: ['b', 'a', 'both'][i] }));
	expect(buildLines(doc(...parted), true).map((l) => l.part)).toEqual(['b', 'a', 'both']);
	const plain = buildLines(doc(line(0, 'a'), line(2, 'b'), line(4, 'c')), true);
	expect(plain.map((l) => l.part)).toEqual(['a', 'b', 'both']);
});

test('lineAt and the instrumental countdown (TV-25): whole seconds to the next line, only between lines', () => {
	const lines = buildLines(doc(line(1, 'a', 'b'), line(10, 'c')), false);
	// A sung line moves up the moment it ends: in the gap the next one is current; after the last, the last.
	expect([0, 1.5, 5, 10.2, 99].map((p) => lineAt(lines, p))).toEqual([0, 0, 1, 1, 1]);
	expect(instrumentalSec(lines, 1.5)).toBeNull();
	expect(instrumentalSec(lines, 5)).toBe(5);
	expect(instrumentalSec(lines, 5.4)).toBe(5);
	expect(instrumentalSec(lines, 99)).toBeNull();
});

test('#6131: an ad-lib sung over by the lead lines either side never takes the view; the view only moves on', () => {
	const at = (lines: { start: number; end: number }[]) =>
		Array.from({ length: 70 }, (_, i) => lineAt(lines, i / 10)).filter((v, i, a) => v !== a[i - 1]);
	// HUMBLE.'s shape: lead, "hol' up" over the handover, lead, "hol' up", lead.
	const humble = [
		{ start: 0, end: 2.2 },
		{ start: 1.8, end: 2.4 },
		{ start: 2.0, end: 4.2 },
		{ start: 3.8, end: 4.4 },
		{ start: 4.0, end: 6.2 }
	];
	expect(at(humble)).toEqual([0, 2, 4]);
	// An ad-lib that starts inside a lead and outlasts it: the lead holds to its end, then the next lead takes over.
	expect(
		at([
			{ start: 0, end: 3 },
			{ start: 1, end: 3.5 },
			{ start: 3.2, end: 5 }
		])
	).toEqual([0, 2]);
	// Lead lines that only touch at the handover each take their turn, as before.
	expect(
		at([
			{ start: 0, end: 2 },
			{ start: 1.9, end: 4 },
			{ start: 3.9, end: 6 }
		])
	).toEqual([0, 1, 2]);
});

test('DL-BLD-197 (T-04 AT-22a): an outro of 8 s or more counts to the song’s end; 7.9 s, or no length, has none', () => {
	const lines = [
		{ start: 8, end: 12 },
		{ start: 15, end: 18 }
	];
	expect(instrumentalSec(lines, 18, 50)).toBe(32);
	expect(instrumentalSec(lines, 30.5, 50)).toBe(20);
	expect(instrumentalSec(lines, 50, 50)).toBeNull();
	expect(instrumentalSec(lines, 20, 25.9)).toBeNull();
	expect(instrumentalSec(lines, 20)).toBeNull();
	// Before the last line nothing changed: the count is to the next line, the song's length aside.
	expect(instrumentalSec(lines, 13, 50)).toBe(2);
	// Unsynced lyrics (every time 0) have no outro.
	expect(instrumentalSec([{ start: 0, end: 0 }], 5, 50)).toBeNull();
});

test('#5004 (T-04 §5): Instrumental is a gap of 8 s or more before the next line, the song start counting', () => {
	const lines = [
		{ start: 8, end: 12 },
		{ start: 15, end: 18 },
		{ start: 26, end: 30 }
	];
	expect([0, 1, 2, 3].map((i) => longGap(lines, i))).toEqual([true, false, true, false]);
	expect(longGap([{ start: 7.9, end: 9 }], 0)).toBe(false);
});

test('TV-21: keyframe offsets are each word start and end over the row span; the fill mirrors the clip', () => {
	const words = [
		{ start: 10, end: 11, from: 0, to: 3 },
		{ start: 12, end: 14, from: 4, to: 8 }
	];
	const edges = [
		{ left: 0, right: 30 },
		{ left: 40, right: 80 }
	];
	const { wipe, fill } = rowKeyframes({ start: 10, end: 14, words }, edges, 80);
	expect(wipe.map((k) => k.offset)).toEqual([0, 0, 0.25, 0.5, 1, 1]);
	expect(wipe.map((k) => k.transform)).toEqual([
		'translateX(-100%)',
		'translateX(-100%)',
		'translateX(-62.5%)',
		'translateX(-50%)',
		'translateX(0%)',
		'translateX(0%)'
	]);
	expect(fill.map((k) => k.transform)).toEqual([
		'translateX(100%)',
		'translateX(100%)',
		'translateX(62.5%)',
		'translateX(50%)',
		'translateX(0%)',
		'translateX(0%)'
	]);
});

test('#3678: a row measured one line ahead at the dim size wipes the same at the sung size, from none of it lit', () => {
	const words = [
		{ start: 10, end: 11, from: 0, to: 3 },
		{ start: 12, end: 14, from: 4, to: 8 }
	];
	const row = { start: 10, end: 14, words };
	// The same words at 32 px (one line ahead) and 48 px (sung): every edge and the width grow by 1.5.
	const edges = (k: number) => [
		{ left: 0, right: 40 * k },
		{ left: 48 * k, right: 96 * k }
	];
	const dim = rowKeyframes(row, edges(1), 96, 0.5);
	const sung = rowKeyframes(row, edges(1.5), 144, 0.5);
	expect(dim).toEqual(sung);
	// The line starts with nothing lit (the wipe hides the whole row) and ends with all of it.
	expect(dim.wipe[0]!.transform).toBe('translateX(-100%)');
	expect(dim.fill[0]!.transform).toBe('translateX(100%)');
	expect(dim.wipe.at(-1)!.transform).toBe('translateX(0%)');
});

test('#3611: a hold past the last word keeps the row wiped; the words keep their times', () => {
	const words = [
		{ start: 10, end: 11, from: 0, to: 3 },
		{ start: 12, end: 14, from: 4, to: 8 }
	];
	const edges = [
		{ left: 0, right: 30 },
		{ left: 40, right: 80 }
	];
	// 4 s of words and 1 s held: each offset is its time over the 5 s.
	const { wipe, fill } = rowKeyframes({ start: 10, end: 14, words }, edges, 80, 1);
	expect(wipe.map((k) => k.offset)).toEqual([0, 0, 0.2, 0.4, 0.8, 0.8, 1]);
	expect(wipe.slice(-3).map((k) => k.transform)).toEqual(['translateX(0%)', 'translateX(0%)', 'translateX(0%)']);
	expect(fill.at(-1)!.transform).toBe('translateX(0%)');
});

test('#4331: an eased wipe closes its gap over EASE_MS, or over the checks’ own gap when they land further apart', () => {
	expect(easeRate(1000, 1120)).toBeCloseTo(1.4);
	expect(easeRate(1000, 880)).toBeCloseTo(0.6);
	expect(easeRate(1000, 1003)).toBe(1);
	// Checks 600 ms apart (a jank): 120 ms over 600, so the one rate until the next check ends on the clock.
	expect(easeRate(1000, 1120, 600)).toBeCloseTo(1.2);
	expect(easeRate(1000, 1120, 100)).toBeCloseTo(1.4);
});

/** A fake row: fake animations that count every write, on a real text node the engine measures. */
function fakeRow(text: string) {
	const anims: { currentTime: number; state: string; writes: number; opts: KeyframeAnimationOptions }[] = [];
	const el = () => {
		const style: Record<string, unknown> = {
			removeProperty: (k: string) => void delete style[k]
		};
		return {
			style,
			animate: (_: Keyframe[], opts: KeyframeAnimationOptions) => {
				const a = {
					opts,
					_t: 0,
					state: 'idle',
					writes: 0,
					/** Writes where it is into the element's inline style, as WAAPI's does. */
					commitStyles() {
						style.transform = `at ${this._t}`;
					},
					get currentTime() {
						return this._t;
					},
					set currentTime(v: number) {
						this._t = v;
						this.writes++;
					},
					play() {
						this.state = 'running';
					},
					pause() {
						this.state = 'paused';
					},
					cancel() {
						this.state = 'idle';
					},
					onfinish: null
				};
				anims.push(a as never);
				return a;
			}
		};
	};
	const host = win.document.createElement('span');
	host.textContent = text;
	return { parts: { text: host.firstChild as unknown as Text, wipe: el() as never, fill: el() as never }, anims };
}

// The engine reports a line or a count, and measures a mounted row, from a task after the frame (TVS-38): let it run.
const reported = () => new Promise((r) => setTimeout(r, 0));

test('DL-BLD-197: in the outro the engine moves past the last line and counts to the song’s end', async () => {
	const lines = buildLines(doc(line(1, 'a', 'b'), line(10, 'c', 'd')), false);
	const clock = { pos: 10.5, playing: true, songSec: () => clock.pos };
	const seen: number[] = [];
	const counts: (number | null)[] = [];
	const engine = createLyricsEngine({
		clock,
		lines,
		durationSec: 44,
		onLine: (i) => seen.push(i),
		onCount: (s) => counts.push(s)
	});
	engine.resync();
	clock.pos = 12;
	engine.resync();
	await reported();
	engine.destroy();
	expect([seen, counts]).toEqual([[1, 2], [32]]);
});

test('#6086: at the song’s end the outro holds, and no line is lit again before T-03', async () => {
	const lines = buildLines(doc(line(1, 'a', 'b'), line(10, 'c', 'd')), false);
	const clock = { pos: 12, playing: true, songSec: () => clock.pos };
	const seen: number[] = [];
	const engine = createLyricsEngine({ clock, lines, durationSec: 44, onLine: (i) => seen.push(i), onCount: () => {} });
	engine.resync();
	// The song ends: the clock stops at its end, then reads past it.
	clock.playing = false;
	for (const pos of [44, 44.2]) {
		clock.pos = pos;
		engine.resync();
	}
	await reported();
	expect(seen).toEqual([2]);
	// A seek back into the last line still lights it.
	clock.pos = 10.5;
	engine.resync();
	await reported();
	engine.destroy();
	expect(seen).toEqual([2, 1]);
});

test('the engine: the line moves once per line, the clock starts each pair, and only real drift is corrected', async () => {
	const lines = buildLines(doc(line(1, 'a', 'b'), line(10, 'c', 'd')), false);
	const clock = { pos: 0, playing: true, songSec: () => clock.pos };
	const seen: number[] = [];
	const counts: (number | null)[] = [];
	const engine = createLyricsEngine({ clock, lines, onLine: (i) => seen.push(i), onCount: (s) => counts.push(s) });
	const row = fakeRow('a b');
	const off = engine.row(lines[0]!, 0, row.parts);
	// Mounted one line ahead and measured, but no pair until its line is current (a paused one still holds a layer).
	expect(row.anims).toHaveLength(0);

	clock.pos = 0.5;
	tick();
	expect(seen, 'never from inside the frame').toEqual([]);
	await reported();
	const [wipe, fill] = row.anims;
	// The line is current: its first row's pair is made where the clock is, 0.5 s before its first word.
	expect([wipe!.currentTime, fill!.currentTime, wipe!.state]).toEqual([-500, -500, 'running']);
	// #3611: it runs HOLD_SEC past the row's last word, never `forwards`, so the check ends it, not the animation.
	const span = (lines[0]!.timing![0]!.end - lines[0]!.timing![0]!.start) * 1000;
	expect([wipe!.opts.duration, wipe!.opts.fill]).toEqual([span + HOLD_SEC * 1000, 'backwards']);
	for (const p of [1.2, 1.9, 2.5]) {
		clock.pos = p;
		tick();
	}
	expect(seen).toEqual([0]);
	expect(row.anims, 'the same pair through the row').toHaveLength(2);
	// The fake animation never moves on its own, so every check finds it behind: each one past 50 ms corrects it.
	const writes = wipe!.writes;
	const rates = () => row.anims.map((a) => (a as { playbackRate?: number }).playbackRate ?? 1);
	clock.pos = 2.5 + 0.03;
	tick();
	expect(wipe!.writes, '30 ms of drift is left alone').toBe(writes);
	expect(rates()).toEqual([1, 1]);
	// #4331: 120 ms eases back over EASE_MS (1.4×, 6.7 ms a frame ahead of the clock), never a 120 ms jump.
	clock.pos = 2.5 + 0.12;
	tick();
	expect(wipe!.writes, 'no jump under JUMP_MS').toBe(writes);
	expect(rates()).toEqual([1.4, 1.4]);
	// Back within a few ms of the clock, it runs at 1 again.
	wipe!.currentTime = fill!.currentTime = 1618;
	tick();
	expect(rates()).toEqual([1, 1]);
	// A seek's gap jumps, at 1.
	wipe!.currentTime = fill!.currentTime = 1000;
	const seeked = wipe!.writes;
	tick();
	expect(wipe!.writes, '620 ms is a seek: one jump').toBe(seeked + 1);
	expect(wipe!.currentTime).toBeCloseTo(1620);
	// A resync (each room update) within a frame of the clock leaves it be; one 30 ms off eases.
	wipe!.currentTime = fill!.currentTime = 1610;
	const resynced = wipe!.writes;
	engine.resync();
	expect([wipe!.writes, ...rates()]).toEqual([resynced, 1, 1]);
	wipe!.currentTime = fill!.currentTime = 1590;
	engine.resync();
	expect(wipe!.writes, 'no jump').toBe(resynced + 1);
	expect(rates()).toEqual([1.1, 1.1]);
	wipe!.currentTime = fill!.currentTime = 1620;
	tick();

	clock.playing = false;
	tick();
	expect([wipe!.state, fill!.state]).toEqual(['paused', 'paused']);
	clock.playing = true;
	tick();
	expect(wipe!.state).toBe('running');

	clock.pos = 5;
	tick(5);
	// #3678: the line moved on; its pair goes in the task that moves the rows, not a frame before it.
	expect(wipe!.state, 'kept through the frame of the move').not.toBe('idle');
	await reported();
	expect(wipe!.state, 'gone with the move; the row rests by its own style').toBe('idle');
	clock.pos = 10.5;
	tick(5);
	await reported();
	expect(seen, 'one move per line, however many checks').toEqual([0, 1]);
	// 0.5 s before the first line, then the line, then 5 s to the next, then it.
	expect(counts).toEqual([1, null, 5, null]);
	expect(row.anims, 'never re-made for a line that is done').toHaveLength(2);

	off();
	engine.destroy();
});

test('a lyrics fix (#2154): unchanged lines stay the same objects, and the lit row keeps its pair through the swap', async () => {
	const lines = buildLines(doc(line(1, 'a', 'b'), line(10, 'c'), line(20, 'e')), false);
	const fixed = keepSame(lines, buildLines(doc(line(1, 'a', 'b'), line(10, 'fixed'), line(20, 'e')), false));
	expect([fixed[0] === lines[0], fixed[1] === lines[1], fixed[2] === lines[2]]).toEqual([true, false, true]);
	expect(fixed[1]!.rows).toEqual(['fixed']);
	// A fix re-times the whole song: a line with the same words and new times takes them, except the one being sung.
	const retimed = buildLines(doc(line(1.2, 'a', 'b'), line(10, 'fixed'), line(20.3, 'e')), false);
	const kept = keepSame(lines, retimed, 'l0');
	expect([kept[0] === lines[0], kept[2] === lines[2], kept[2]!.start]).toEqual([true, false, 20.3]);

	const clock = { pos: 1.5, playing: false, songSec: () => clock.pos };
	const seen: number[] = [];
	const told: (readonly BuiltLine[])[] = [];
	const engine = createLyricsEngine({
		clock,
		lines,
		onLine: (i) => seen.push(i),
		onCount: () => {},
		onLines: (l) => told.push(l)
	});
	const row = fakeRow('a b');
	engine.row(lines[0]!, 0, row.parts);
	await reported();
	tick();
	await reported();
	expect([row.anims.length, seen]).toEqual([2, [0]]);
	// Paused on line 0, the host fixes line 1 and the song is re-timed: the lit row is left as it was.
	const shown = engine.swap(retimed);
	expect([shown[0] === lines[0], shown[1]!.rows[0]]).toEqual([true, 'fixed']);
	tick(3);
	await reported();
	expect(row.anims, 'no new animation for a row the fix left alone').toHaveLength(2);
	expect(row.anims[0]!.state).toBe('paused');
	expect(seen, 'still on the same line').toEqual([0]);
	expect(told, 'nothing re-timed while the kept line is sung').toEqual([]);
	// The fixed line is the one it moves to next.
	clock.pos = 10.2;
	tick();
	await reported();
	expect(seen).toEqual([0, 1]);
	// #3779: moved on, the kept line takes the fix's times, so a restart sings it on them; the rest stay as shown.
	expect(told).toHaveLength(1);
	expect([told[0]![0]!.start, told[0]![0] === lines[0], told[0]![1] === shown[1], told[0]![2] === shown[2]]).toEqual([
		1.2,
		false,
		true,
		true
	]);
	engine.destroy();
});

test('#3779: a fix that moves the sung line later re-times it only past its new end, so the stage never goes back to it', async () => {
	const lines = buildLines(doc(line(1, 'a', 'b'), line(10, 'c'), line(20, 'e')), false);
	const clock = { pos: 1.5, playing: true, songSec: () => clock.pos };
	const seen: number[] = [];
	const told: (readonly BuiltLine[])[] = [];
	const engine = createLyricsEngine({
		clock,
		lines,
		onLine: (i) => seen.push(i),
		onCount: () => {},
		onLines: (l) => told.push(l)
	});
	tick();
	await reported();
	// Sung (it ends at 2.8 s), the line is re-timed a second later: it now ends at 3.8 s.
	engine.swap(buildLines(doc(line(2, 'a', 'b'), line(11, 'c'), line(21, 'e')), false));
	for (const pos of [2.0, 3.0, 3.5]) {
		clock.pos = pos;
		tick();
		await reported();
	}
	// Past its old end, the stage moves on (as before the fix), and stays: between the two ends, no retime.
	expect([seen, told.length]).toEqual([[0, 1], 0]);
	clock.pos = 4.2;
	tick();
	await reported();
	expect(seen, 'never back to the line it left').toEqual([0, 1]);
	expect([told.length, told[0]?.[0]?.start], 'past the new end, it takes the new times').toEqual([1, 2]);
	engine.destroy();
});

test("a two-row line's second pair is made only as its row starts, so one row holds a pair at a time", async () => {
	const long = line(0, 'And', 'I', 'have', 'been', 'doing', 'just', 'fine', 'tonight', 'yes');
	// The large look (cap 36) splits the 43-character line in two.
	const [built] = buildLines(doc(long), false, { look: 1.25 });
	expect(built!.timing).toHaveLength(2);
	const clock = { pos: 0.2, playing: true, songSec: () => clock.pos };
	const engine = createLyricsEngine({ clock, lines: [built!], onLine: () => {}, onCount: () => {} });
	const first = fakeRow('And I have been doing');
	const second = fakeRow('just fine tonight yes');
	engine.row(built!, 0, first.parts);
	engine.row(built!, 1, second.parts);
	// Each row is measured in a task after its mount.
	await reported();
	tick();
	expect([first.anims.length, second.anims.length]).toEqual([2, 0]);
	// Row 2 starts at 5 s: one check before it, its pair is made; row 1 is done by then and its pair gone.
	clock.pos = 4.95;
	tick();
	expect([first.anims[0]!.state, second.anims.length]).toEqual(['idle', 2]);
	expect(second.anims[0]!.currentTime).toBeCloseTo(-50);
	engine.destroy();
});

test('#5641: a middle row of three rests sung once its turn is past (`data-sung`), the rows still lit one at a time', async () => {
	const l = line(0, ...'We were dancing in the kitchen with the radio on and the windows wide open'.split(' '));
	const [built] = buildLines(doc(l), false, { look: 1.25 });
	expect(built!.timing!.map((r) => r.start)).toEqual([0, 5, 10]);
	const clock = { pos: 0.2, playing: true, songSec: () => clock.pos };
	const engine = createLyricsEngine({ clock, lines: [built!], onLine: () => {}, onCount: () => {} });
	const rows = built!.rows.map((text, i) => {
		const r = fakeRow(text);
		const parent = win.document.createElement('span');
		Object.assign(r.parts.wipe, { parentElement: parent });
		engine.row(built!, i, r.parts);
		return { ...r, parent };
	});
	const sung = () => rows.map((r) => r.parent.hasAttribute('data-sung'));
	await reported();
	const live = () => rows.map((r) => r.anims.some((a) => a.state !== 'idle'));
	clock.pos = 7;
	tick();
	expect([live(), sung()]).toEqual([
		[false, true, false],
		[false, false, false]
	]);
	clock.pos = 10.5;
	tick();
	expect([live(), sung()]).toEqual([
		[false, false, true],
		[false, true, false]
	]);
	// Sought back into its turn, it is lit again, not resting sung.
	clock.pos = 6;
	tick();
	expect(sung()).toEqual([false, false, false]);
	engine.destroy();
});

test('#5641: at the line change a middle row stays sung until the task that moves the rows, never a frame unsung', async () => {
	const l = line(0, ...'We were dancing in the kitchen with the radio on and the windows wide open'.split(' '));
	const built = buildLines(doc(l, line(20, 'and', 'then')), false, { look: 1.25 });
	const clock = { pos: 10.5, playing: true, songSec: () => clock.pos };
	const moves: number[] = [];
	const engine = createLyricsEngine({ clock, lines: built, onLine: (i) => moves.push(i), onCount: () => {} });
	const rows = built[0]!.rows.map((text, i) => {
		const r = fakeRow(text);
		const parent = win.document.createElement('span');
		Object.assign(r.parts.wipe, { parentElement: parent });
		engine.row(built[0]!, i, r.parts);
		return { ...r, parent };
	});
	const sung = () => rows.map((r) => r.parent.hasAttribute('data-sung'));
	await reported();
	tick();
	await reported();
	expect(sung()).toEqual([false, true, false]);
	moves.length = 0;
	// The line ends at 14.8 s: the check sees the next line, and the row moves up a task later.
	clock.pos = 15;
	tick();
	expect([moves, sung()]).toEqual([[], [false, true, false]]);
	await reported();
	expect([moves, sung()]).toEqual([[1], [false, false, false]]);
	engine.destroy();
});

test("rows under one check apart: the check that makes row 2's pair drops row 1's, so never two at once", async () => {
	// Row 1's last word ends at 3.95 s, row 2's first word starts at 4 s: 50 ms apart.
	const words = ['And', 'I', 'have', 'been', 'doing', 'just', 'fine', 'tonight', 'yes'].map((word, i) => ({
		word,
		start: i * 0.8,
		end: i === 4 ? 3.95 : i * 0.8 + 0.5
	}));
	const doc0 = doc({ start: 0, end: 7.5, text: words.map((w) => w.word).join(' '), words });
	// The large look (cap 36) splits the 43-character line in two.
	const [built] = buildLines(doc0, false, { look: 1.25 });
	const [r1, r2] = built!.timing!;
	expect(r2!.start - r1!.end).toBeLessThan(0.1);
	const clock = { pos: 0.1, playing: true, songSec: () => clock.pos };
	const engine = createLyricsEngine({ clock, lines: [built!], onLine: () => {}, onCount: () => {} });
	const first = fakeRow('And I have been doing');
	const second = fakeRow('just fine tonight yes');
	engine.row(built!, 0, first.parts);
	engine.row(built!, 1, second.parts);
	await reported();
	// Every check through the hand-over: at most one row holds a live pair.
	for (let p = r1!.end - 0.2; p < r2!.start + 0.2; p += 0.01) {
		clock.pos = p;
		tick();
		const live = [first, second].filter((r) => r.anims.some((a) => a.state !== 'idle')).length;
		expect(live, `at ${p.toFixed(2)} s`).toBeLessThanOrEqual(1);
	}
	expect(second.anims.length).toBe(2);
	engine.destroy();
});

test('#3678: a passed last row stays wiped through until its line moves on, and goes in the task that moves it', async () => {
	// Row 2's last word ends at 6.9 s; the line runs to 7.5 s, then the next line is current.
	const words = ['And', 'I', 'have', 'been', 'doing', 'just', 'fine', 'tonight', 'yes'].map((word, i) => ({
		word,
		start: i * 0.8,
		end: i * 0.8 + 0.5
	}));
	const text = words.map((w) => w.word).join(' ');
	const lines = buildLines(doc({ start: 0, end: 7.5, text, words }, line(10, 'c')), false, { look: 1.25 });
	const r2 = lines[0]!.timing![1]!;
	const clock = { pos: 0.1, playing: true, songSec: () => clock.pos };
	const seen: number[] = [];
	const engine = createLyricsEngine({ clock, lines, onLine: (i) => seen.push(i), onCount: () => {} });
	const second = fakeRow('just fine tonight yes');
	engine.row(lines[0]!, 1, second.parts);
	await reported();
	clock.pos = 6.5;
	tick();
	expect(second.anims.map((a) => a.state)).toEqual(['running', 'running']);
	// Past its last word, before the line ends: held at its end, wiped through, not dropped to its unsung rest.
	clock.pos = 7.2;
	tick();
	expect(second.anims.map((a) => a.state)).toEqual(['paused', 'paused']);
	expect(second.anims[0]!.currentTime).toBeCloseTo((r2.end - r2.start) * 1000);
	clock.pos = 7.6;
	tick();
	expect(second.anims[0]!.state, 'still held in the frame of the move').toBe('paused');
	await reported();
	expect([second.anims[0]!.state, seen.at(-1)]).toEqual(['idle', 1]);
	engine.destroy();
});

test("#3603: with a ResizeObserver, a mounted row is measured at the observer's report on its wipe, not from a task", async () => {
	const observers: { cb: () => void; on: unknown[]; off: boolean }[] = [];
	g.ResizeObserver = class {
		o: { cb: () => void; on: unknown[]; off: boolean };
		constructor(cb: () => void) {
			this.o = { cb, on: [], off: false };
			observers.push(this.o);
		}
		observe(el: unknown) {
			this.o.on.push(el);
		}
		disconnect() {
			this.o.off = true;
		}
	};
	try {
		const lines = buildLines(doc(line(0, 'a', 'b'), line(5, 'c')), false);
		const clock = { pos: 0.2, playing: true, songSec: () => clock.pos };
		const engine = createLyricsEngine({ clock, lines, onLine: () => {}, onCount: () => {} });
		const row = fakeRow('a b');
		engine.row(lines[0]!, 0, row.parts);
		expect(observers.map((o) => o.on)).toEqual([[row.parts.wipe]]);
		await reported();
		tick();
		expect(row.anims, 'nothing measured before the report').toHaveLength(0);
		observers[0]!.cb();
		expect(row.anims, 'measured and armed at the report: its line is current').toHaveLength(2);
		expect(observers[0]!.off, 'one report, then the observer goes').toBe(true);
		// A row still waiting when the engine goes is let go with it.
		engine.row(lines[1]!, 0, fakeRow('c').parts);
		engine.destroy();
		expect(observers[1]!.off).toBe(true);
	} finally {
		delete g.ResizeObserver;
	}
});

test('#5641: a row the fit hid in the frame of its report (not rendered) is measured when it next shows, not at 0', async () => {
	const observers: { cb: () => void; off: boolean }[] = [];
	g.ResizeObserver = class {
		o: { cb: () => void; off: boolean };
		constructor(cb: () => void) {
			this.o = { cb, off: false };
			observers.push(this.o);
		}
		observe() {}
		disconnect() {
			this.o.off = true;
		}
	};
	try {
		const lines = buildLines(doc(line(0, 'a', 'b')), false);
		const clock = { pos: 0.2, playing: true, songSec: () => clock.pos };
		const engine = createLyricsEngine({ clock, lines, onLine: () => {}, onCount: () => {} });
		const row = fakeRow('a b');
		let shown = false;
		Object.assign(row.parts.wipe, { getClientRects: () => (shown ? [{}] : []) });
		engine.row(lines[0]!, 0, row.parts);
		await reported();
		tick();
		observers[0]!.cb();
		expect([row.anims.length, observers.length], 'hidden: not measured, watched again').toEqual([0, 2]);
		shown = true;
		observers[1]!.cb();
		expect(row.anims, 'shown: measured and armed').toHaveLength(2);
		engine.destroy();
	} finally {
		delete g.ResizeObserver;
	}
});

test('#3800: held (paused), the engine has no frame callback and no live pair; the lit row stays where it stopped', async () => {
	const lines = buildLines(doc(line(1, 'a', 'b'), line(10, 'c', 'd')), false);
	const clock = { pos: 1.5, playing: true, songSec: () => clock.pos };
	const users = frameStats().users;
	const engine = createLyricsEngine({ clock, lines, onLine: () => {}, onCount: () => {} });
	expect(frameStats().users).toBe(users + 1);
	const row = fakeRow('a b');
	const off = engine.row(lines[0]!, 0, row.parts);
	await reported();
	tick();
	const wipe = row.parts.wipe as unknown as { style: Record<string, unknown> };
	expect(row.anims.map((a) => a.state)).toEqual(['running', 'running']);

	clock.playing = false;
	engine.hold(true);
	expect(frameStats().users, 'the check stops').toBe(users);
	expect(
		row.anims.map((a) => a.state),
		'cancelled, so no layer'
	).toEqual(['idle', 'idle']);
	expect(wipe.style.transform, 'drawn where it stopped').toBe('at 500');
	tick(3);
	// A seek while held checks once: its pair is made where the clock is and held again at once.
	clock.pos = 2;
	engine.resync();
	expect(row.anims.every((a) => a.state === 'idle')).toBe(true);
	expect(wipe.style.transform).toBe('at 1000');

	clock.playing = true;
	engine.hold(false);
	expect(frameStats().users, 'the check is back').toBe(users + 1);
	expect(row.anims.at(-1)!.state, 'a new pair, playing').toBe('running');
	expect(wipe.style.transform, 'the inline hold goes').toBeUndefined();

	off();
	engine.destroy();
	expect(frameStats().users).toBe(users);
});

test('#3800: a held row that cannot commit its place (not rendered) keeps its paused pair, and no inline hold', async () => {
	const lines = buildLines(doc(line(1, 'a', 'b')), false);
	const clock = { pos: 1.5, playing: true, songSec: () => clock.pos };
	const engine = createLyricsEngine({ clock, lines, onLine: () => {}, onCount: () => {} });
	const row = fakeRow('a b');
	const off = engine.row(lines[0]!, 0, row.parts);
	await reported();
	tick();
	for (const a of row.anims)
		(a as unknown as { commitStyles: () => void }).commitStyles = () => {
			throw new Error('InvalidModificationError');
		};
	clock.playing = false;
	expect(() => engine.hold(true)).not.toThrow();
	expect(row.anims.map((a) => a.state)).toEqual(['paused', 'paused']);
	expect((row.parts.wipe as unknown as { style: Record<string, unknown> }).style.transform).toBeUndefined();
	off();
	engine.destroy();
});

test('#4410 review: the first check after a resume eases over EASE_MS, not over the pause as the gap', async () => {
	const real = performance.now;
	let now = real.call(performance);
	performance.now = () => now;
	const lines = buildLines(doc(line(1, 'a', 'b')), false);
	const clock = { pos: 1.5, playing: true, songSec: () => clock.pos };
	const engine = createLyricsEngine({ clock, lines, onLine: () => {}, onCount: () => {} });
	const row = fakeRow('a b');
	const off = engine.row(lines[0]!, 0, row.parts);
	try {
		await reported();
		tick();
		// Not rendered, so the held row keeps its paused pair (#3800), which the resume plays on from where it was.
		for (const a of row.anims)
			(a as unknown as { commitStyles: () => void }).commitStyles = () => {
				throw new Error('InvalidModificationError');
			};
		clock.playing = false;
		engine.hold(true);
		// 5 s paused; the room resumes 120 ms on from where the wipe stopped.
		now += 5000;
		clock.pos += 0.12;
		clock.playing = true;
		engine.hold(false);
		// 120 ms over EASE_MS: over the 5 s pause it would be 1.024, and the wipe would stay behind all line.
		for (const a of row.anims) expect((a as { playbackRate?: number }).playbackRate).toBeCloseTo(1.4);
	} finally {
		off();
		engine.destroy();
		performance.now = real;
	}
});

test("#3801: `onCheck` runs once per check, inside the engine's one frame callback", () => {
	const lines = buildLines(doc(line(1, 'a')), false);
	const clock = { pos: 0, playing: true, songSec: () => clock.pos };
	let calls = 0;
	const users = frameStats().users;
	const engine = createLyricsEngine({ clock, lines, onLine: () => {}, onCount: () => {}, onCheck: () => calls++ });
	expect(frameStats().users).toBe(users + 1);
	tick(3);
	expect(calls).toBe(3);
	engine.hold(true);
	tick(3);
	expect(calls, 'one check as it holds, then none').toBe(4);
	engine.destroy();
});
