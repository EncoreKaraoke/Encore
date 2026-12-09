// DL-BLD-81 (#3868): G-22 packed shows whole rows only above the actions, then "+{n} more before you".
import { expect, test } from 'bun:test';
import { fitRows } from '$lib/client/turn/fit-rows';

// Rows 60 px tall from 300: bottoms 360, 420, … 780.
const bottoms = Array.from({ length: 8 }, (_, i) => 360 + i * 60);

test('every row fits: all of them, and no more row', () => {
	expect(fitRows(bottoms, 780, 50, 3)).toBe(8);
	expect(fitRows([], 100, 50, 3)).toBe(0);
});

test('some do not: the rows that fit with the more row under them, never one cut', () => {
	// 600 - 50 leaves room down to 550: bottoms 360, 420, 480, 540.
	expect(fitRows(bottoms, 600, 50, 3)).toBe(4);
});

test('never fewer than the floor (the now row and 2), however little room', () => {
	expect(fitRows(bottoms, 300, 50, 3)).toBe(3);
	expect(fitRows(bottoms.slice(0, 2), 300, 50, 3)).toBe(2);
});
