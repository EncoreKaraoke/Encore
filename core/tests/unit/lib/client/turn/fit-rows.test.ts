// DL-BLD-81 (#3868): G-22 packed shows whole rows only above the actions, then "+{n} more before you".
import { expect, test } from 'bun:test';
import { fitRows, rowFloor } from '$lib/client/turn/fit-rows';

// Rows 60 px tall from 300: bottoms 360, 420, … 780.
const bottoms = Array.from({ length: 8 }, (_, i) => 360 + i * 60);

test('every row fits: all of them, and no more row', () => {
	expect(fitRows(bottoms, 780, 50, 2)).toBe(8);
	expect(fitRows([], 100, 50, 2)).toBe(0);
});

test('some do not: the rows that fit with the more row under them, never one cut', () => {
	// 600 - 50 leaves room down to 550: bottoms 360, 420, 480, 540.
	expect(fitRows(bottoms, 600, 50, 2)).toBe(4);
});

test('never fewer than the floor (2 rows), however little room', () => {
	expect(fitRows(bottoms, 300, 50, 2)).toBe(2);
	expect(fitRows(bottoms.slice(0, 1), 300, 50, 2)).toBe(1);
});

// #4427: at 130 % no row is ever cut under the actions. Measured at 390 × 844 with the coach mark open: rows end at
// 490, 570 and 650; the actions leave room down to 516; the "+{n} more" line takes 52.
test('at 130 % only whole rows: one when it fits, none and just the more line when not one does (#4427)', () => {
	expect(rowFloor(100)).toBe(2);
	const floor = rowFloor(130);
	expect(fitRows([490, 570, 650], 516, 52, floor)).toBe(0);
	// With the coach mark put away the rows start 70 higher: the now row fits, the next does not.
	expect(fitRows([420, 500, 580], 516, 52, floor)).toBe(1);
	// Still every row when all of them fit, and no more line.
	expect(fitRows([420, 500], 516, 52, floor)).toBe(2);
});
