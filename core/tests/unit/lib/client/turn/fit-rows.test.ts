// DL-BLD-81 (#3868): G-22 packed shows whole rows only above the actions, then "+{n} more before you".
import { expect, test } from 'bun:test';
import { fitRows } from '$lib/client/turn/fit-rows';

// Rows 60 px tall from 300: bottoms 360, 420, … 780.
const bottoms = Array.from({ length: 8 }, (_, i) => 360 + i * 60);

test('every row fits: all of them, and no more row', () => {
	expect(fitRows(bottoms, 780, 50)).toBe(8);
	expect(fitRows([], 100, 50)).toBe(0);
});

test('some do not: the rows that fit with the more row under them, never one cut', () => {
	// 600 - 50 leaves room down to 550: bottoms 360, 420, 480, 540.
	expect(fitRows(bottoms, 600, 50)).toBe(4);
});

// #4427: at 130 % no row is ever cut under the actions. Measured at 390 × 844 with the coach mark open: rows end at
// 490, 570 and 650; the actions leave room down to 516; the "+{n} more" line takes 52.
test('at 130 % only whole rows: one when it fits, none and just the more line when not one does (#4427)', () => {
	expect(fitRows([490, 570, 650], 516, 52)).toBe(0);
	// With the coach mark put away the rows start 70 higher: the now row fits, the next does not.
	expect(fitRows([420, 500, 580], 516, 52)).toBe(1);
	// Still every row when all of them fit, and no more line.
	expect(fitRows([420, 500], 516, 52)).toBe(2);
});

// At 100 % too the floor of two rows gives way when they don't fit (320 × 640, or under the S-01 banner): one row and
// the more line, or the more line alone, never a row cut under the actions.
test('at 100 % the two-row floor gives way when two rows do not fit', () => {
	// 440 - 50 leaves room down to 390: only the row ending at 360.
	expect(fitRows(bottoms, 440, 50)).toBe(1);
	expect(fitRows(bottoms, 400, 50)).toBe(0);
});
