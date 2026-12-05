// The ruling on #3012: tvPerf's frame-gap and host-pause rules (tests/playwright/world/tv-perf-rules.ts).
import { expect, test } from 'bun:test';
import { overGap, slowGaps, splitLongTasks, workMs } from '../../playwright/world/tv-perf-rules';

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

test('a frame gap inside a host pause is excused; one outside it still fails', () => {
	const frames = [0, 16.7, 160, 176.7, 260, 276.7];
	const { gaps, excused } = slowGaps(frames, 50, [{ start: 20, ms: 130, who: '' }]);
	expect(excused.map(Math.round)).toEqual([143]);
	expect(gaps.map(Math.round)).toEqual([83]);
});
