// The ruling on #3012: tvPerf's frame-gap and host-pause rules (tests/playwright/world/tv-perf-rules.ts).
import { expect, test } from 'bun:test';
import {
	countedLayers,
	growthFailures,
	memoryFailures,
	overGap,
	slowGaps,
	splitLongTasks,
	workMs
} from '../../playwright/world/tv-perf-rules';

// ENC-TVP-009: the memory gate's three rules, each failing alone.
const MEM = { heapMb: 40, heapGrowthMb: 2, pageMb: 200 };
test('memory: under 40 MB, flat to 2 MB and a page under 200 MB passes; each breach fails on its own', () => {
	expect(memoryFailures([20, 21.5, 22], 150, MEM, 'x')).toEqual([]);
	expect(memoryFailures([20, 22, 40], 150, MEM, 'x').join('\n')).toMatch(/heap: 40\.0 MB after song 3/);
	expect(memoryFailures([20, 21, 22.1], 150, MEM, 'x')).toEqual([
		'heap not flat: song 3 is 2.1 MB over song 1, over 2 MB, x'
	]);
	// Song 2 may peak; only song 3 against song 1 is the flat rule.
	expect(memoryFailures([20, 30, 21], 150, MEM, 'x')).toEqual([]);
	expect(memoryFailures([20, 20, 20], 200, MEM, 'x')).toEqual(['page: 200.0 MB, not under 200 MB, x']);
});

test('T-04-AT-12: a count may shrink or grow within its allowance; one over it fails, by name', () => {
	const allow = { rows: 0, nodes: 20 };
	expect(growthFailures({ rows: 4, nodes: 300 }, { rows: 3, nodes: 320 }, allow, 'x')).toEqual([]);
	expect(growthFailures({ rows: 4, nodes: 300 }, { rows: 5, nodes: 321 }, allow, 'x')).toEqual([
		'grew: rows 4 → 5, over +0, x',
		'grew: nodes 300 → 321, over +20, x'
	]);
});

// tvBudget's layer count (TVS-28a, the ruling on #2111): a lyric row's clip-and-mirror pair is one, even in a
// snapshot that names no node; nothing else is folded (#3045 review).
const WIPE = ['ActiveTransformAnimation'];
const GROUP = ['ActiveTransformAnimation', 'ActiveOpacityAnimation'];
const layer = (box: string, why: string[], named: boolean, mirror = false) => ({ box, why, named, mirror });

test('the wipe pair counts once, named (by its class) or not (by its box and transform alone)', () => {
	expect(countedLayers([layer('698×55@0,0', WIPE, true), layer('698×55@0,0', WIPE, true, true)])).toHaveLength(1);
	expect(countedLayers([layer('698×55@0,0', WIPE, false), layer('698×55@0,0', WIPE, false)])).toHaveLength(1);
	expect(countedLayers([layer('698×55@0,0', WIPE, true), layer('698×55@0,0', WIPE, false)])).toHaveLength(1);
});

test('two unnamed fountain groups in one box (transform and opacity) are two layers, not a pair', () => {
	expect(countedLayers([layer('150×153@0,0', GROUP, false), layer('150×153@0,0', GROUP, false)])).toHaveLength(2);
	// Two unnamed wipe-shaped layers in different boxes are two as well.
	expect(countedLayers([layer('698×55@0,0', WIPE, false), layer('698×55@0,60', WIPE, false)])).toHaveLength(2);
	// A layer with no reason, or a named mirror, never counts.
	expect(countedLayers([layer('10×10@0,0', [], true), layer('698×55@0,0', WIPE, true, true)])).toHaveLength(0);
});

test('a gap is over 50 ms to the whole millisecond: three 60 Hz frames pass, a fourth does not', () => {
	expect(overGap(50, 50)).toBe(false);
	expect(overGap(50.4, 50)).toBe(false);
	expect(overGap(50.6, 50)).toBe(true);
	expect(overGap(66.7, 50)).toBe(true);
});

test('traced work is the union of the work spans: nested spans count once, other events not at all', () => {
	const main = [
		{ name: 'TimerFire', ts: 1_000, dur: 4_000 },
		{ name: 'FunctionCall', ts: 1_500, dur: 2_000 },
		{ name: 'Layout', ts: 8_000, dur: 1_000 },
		{ name: 'LocalFrameView::ScheduleAnimation', ts: 0, dur: 100_000 }
	];
	expect(workMs(main, 0, 100_000)).toBe(5);
	// Clipped to the window.
	expect(workMs(main, 4_000, 8_500)).toBe(1.5);
});

test('a long task with under 5 ms of traced work is a host pause; one with real work fails', () => {
	// The trace's clock is the page's, shifted: page 0 ms is trace 1 000 000 µs.
	const anchor = { ts: 1_000_000, ms: 0 };
	const main = [
		{ name: 'FunctionCall', ts: 1_100_000, dur: 2_000 },
		{ name: 'FunctionCall', ts: 1_500_000, dur: 40_000 },
		{ name: 'UpdateLayoutTree', ts: 1_540_000, dur: 20_000 }
	];
	const long = [
		{ start: 100, ms: 140, who: '' },
		{ start: 500, ms: 70, who: '' },
		{ start: 900, ms: 30, who: '' }
	];
	const { real, pauses } = splitLongTasks(long, main, anchor, 50, 5);
	expect(pauses.map((p) => [p.start, p.workMs])).toEqual([[100, 2]]);
	expect(real.map((t) => t.start)).toEqual([500]);
	// With no anchor, nothing is excused.
	expect(splitLongTasks(long, main, null, 50, 5).real).toHaveLength(2);
});

test('a long task the trace does not cover whole is real: its work may just be missing (#3019 review)', () => {
	const anchor = { ts: 1_000_000, ms: 0 };
	// The trace ends at 1 300 000 µs (page 300 ms): a task from 280 ms to 400 ms runs past it, and one that started
	// before the anchor is outside it too. Neither has traced work, and neither may be called a pause.
	const main = [{ name: 'FunctionCall', ts: 1_290_000, dur: 10_000 }];
	const long = [
		{ start: 280, ms: 120, who: '' },
		{ start: -40, ms: 80, who: '' }
	];
	const { real, pauses } = splitLongTasks(long, main, anchor, 50, 5);
	expect(pauses).toEqual([]);
	expect(real.map((t) => t.start)).toEqual([280, -40]);
});

test('a gap is excused only when what is left of it outside the pauses is within budget (#3019 review)', () => {
	// A 400 ms stall that touches a 55 ms pause, and a 300 ms stall that starts 5 ms before a pause ends, still fail.
	expect(slowGaps([0, 400], 50, [{ start: 10, ms: 55, who: '' }]).gaps).toEqual([400]);
	expect(slowGaps([100, 400], 50, [{ start: 40, ms: 65, who: '' }]).gaps).toEqual([300]);
	// A gap the pause accounts for, all but 30 ms of it, is excused; two overlapping pauses are counted once.
	expect(slowGaps([0, 130], 50, [{ start: 10, ms: 100, who: '' }]).excused).toEqual([130]);
	expect(
		slowGaps([0, 130], 50, [
			{ start: 10, ms: 60, who: '' },
			{ start: 20, ms: 30, who: '' }
		]).gaps
	).toEqual([130]);
});

test('a frame gap inside a host pause is excused; one outside it still fails', () => {
	const frames = [0, 16.7, 160, 176.7, 260, 276.7];
	const { gaps, excused } = slowGaps(frames, 50, [{ start: 20, ms: 130, who: '' }]);
	expect(excused.map(Math.round)).toEqual([143]);
	expect(gaps.map(Math.round)).toEqual([83]);
});
