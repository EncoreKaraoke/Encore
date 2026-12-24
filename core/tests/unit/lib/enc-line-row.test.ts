// C6's pure parts (02 C6, QA-15): the shared gesture classifier, the swipe release thresholds (Remove's and the song
// row's Add), and the grip's keyboard reducer with its announcements.
import { test, expect } from 'bun:test';
import { addRelease, ADD_PEEK_PX, classifyDrag, swipeRelease, OPEN_PX, REMOVE_PX } from '$lib/components/enc/gesture';
import { dragTarget, reorderKey } from '$lib/components/enc/line-row/useReorder.svelte';
import { rowName } from '$lib/components/enc/line-row/who';
import { LINE_ROW_WORDS } from '$lib/copy/kit';

const sr = LINE_ROW_WORDS.sr;

test('R2-12: your own name reads You, lead or partner; a duet you joined reads "Alex + You"', () => {
	const alex = { id: 'alex', firstName: 'Alex' };
	const sam = { id: 'sam', firstName: 'Sam' };
	expect([rowName(alex, 'sam', 'You'), rowName(sam, 'sam', 'You')]).toEqual(['Alex', 'You']);
	expect([rowName(sam, 'sam', 'You'), rowName(alex, 'sam', 'You')]).toEqual(['You', 'Alex']);
	expect(rowName(sam, undefined, 'You')).toBe('Sam');
});

test('C-ROW-03: a drag picks an axis only past a 10 px slop and at twice the other axis', () => {
	expect(classifyDrag(9, 0)).toBeNull();
	expect(classifyDrag(10, 0)).toBeNull();
	expect(classifyDrag(-11, 0)).toBe('x');
	expect(classifyDrag(-21, 10)).toBe('x');
	expect(classifyDrag(-20, 10)).toBeNull();
	expect(classifyDrag(5, 30)).toBe('y');
	expect(classifyDrag(15, 15)).toBeNull();
});

test('C-ROW-03: a release opens past 44 px, removes past 60 % of the row, else snaps back', () => {
	expect(OPEN_PX).toBe(44);
	expect(REMOVE_PX).toBe(88);
	expect(swipeRelease(43, 360)).toBe('close');
	expect(swipeRelease(44, 360)).toBe('open');
	expect(swipeRelease(215, 360)).toBe('open');
	expect(swipeRelease(216, 360)).toBe('remove');
	expect(swipeRelease(50, 0)).toBe('open');
});

test('NG-059: a swipe right adds only past 40 % of the row; the peek is 56 px', () => {
	expect(ADD_PEEK_PX).toBe(56);
	expect(addRelease(144, 360)).toBe(false);
	expect(addRelease(145, 360)).toBe(true);
	expect(addRelease(ADD_PEEK_PX, 360)).toBe(false);
	expect(addRelease(50, 0)).toBe(false);
});

test('C-ROW-02: Space or Enter picks up, arrows move and say where, Space or Enter drops, Escape puts it back', () => {
	const title = 'Dancing Queen';
	expect(reorderKey(sr, 'ArrowDown', null, 1, 13, title)).toEqual({
		kind: 'hint',
		say: 'Press Space to pick up Dancing Queen first.'
	});
	const pick = reorderKey(sr, ' ', null, 1, 13, title);
	expect(pick).toEqual({
		kind: 'pick',
		held: { from: 1, at: 1 },
		say: 'Picked up Dancing Queen, 2nd of 13. Use the arrow keys to move it, Space to drop it, Escape to put it back.'
	});
	// G-20 §6 (#4963): Enter picks up too.
	expect(reorderKey(sr, 'Enter', null, 1, 13, title)).toEqual(pick);
	const down = reorderKey(sr, 'ArrowDown', { from: 1, at: 1 }, 1, 13, title);
	expect(down).toEqual({ kind: 'move', held: { from: 1, at: 2 }, say: 'Dancing Queen, 3rd of 13' });
	expect(reorderKey(sr, 'ArrowUp', { from: 1, at: 0 }, 1, 13, title)).toMatchObject({
		held: { at: 0 },
		say: "Dancing Queen, 1st of 13 It's at the top."
	});
	expect(reorderKey(sr, 'ArrowDown', { from: 1, at: 12 }, 1, 13, title)).toMatchObject({
		say: "Dancing Queen, 13th of 13 It's at the bottom."
	});
	expect(reorderKey(sr, 'Enter', { from: 1, at: 3 }, 1, 13, title)).toEqual({
		kind: 'drop',
		to: 3,
		say: 'Dropped Dancing Queen at 4th. Undo is in the message.'
	});
	expect(reorderKey(sr, ' ', { from: 1, at: 1 }, 1, 13, title)).toMatchObject({ kind: 'drop', to: 1 });
	expect(reorderKey(sr, 'Escape', { from: 1, at: 5 }, 1, 13, title)).toEqual({
		kind: 'cancel',
		say: 'Put back. Dancing Queen is 2nd again.'
	});
	expect(reorderKey(sr, 'a', { from: 1, at: 1 }, 1, 13, title)).toEqual({ kind: 'none' });
});

test('proposal 14: the grip stops one row below an On deck row that keeps its place, and says so', () => {
	const title = 'Dancing Queen';
	// The held row is 1st, so 2nd is as high as this row goes.
	expect(reorderKey(sr, 'ArrowUp', { from: 1, at: 1 }, 1, 4, title, 1)).toEqual({
		kind: 'move',
		held: { from: 1, at: 1 },
		say: 'Dancing Queen, 2nd of 4. On deck keeps its place.'
	});
	expect(reorderKey(sr, 'ArrowUp', { from: 3, at: 2 }, 3, 4, title, 1)).toMatchObject({ held: { from: 3, at: 1 } });
	const even = rest([56, 56, 56, 56], 3);
	expect(dragTarget(3, 4, -500, even, 1)).toBe(1);
});

/** Rows of these heights stacked from 0 with no gap, the one at `at` dragged. */
const rest = (heights: number[], at: number) => {
	const tops = heights.map((_, i) => heights.slice(0, i).reduce((a, b) => a + b, 0));
	return { mids: tops.map((t, i) => t + heights[i]! / 2), at, top: tops[at]!, bottom: tops[at]! + heights[at]! };
};

test('C-ROW-01: a pointer drag lands past each row whose middle it crosses, clamped to the list', () => {
	const even = rest([56, 56, 56, 56, 56], 2);
	expect(dragTarget(2, 5, 0, even)).toBe(2);
	expect(dragTarget(2, 5, 30, even)).toBe(3);
	expect(dragTarget(2, 5, -27, even)).toBe(2);
	expect(dragTarget(2, 5, -29, even)).toBe(1);
	expect(dragTarget(2, 5, 500, even)).toBe(4);
	expect(dragTarget(2, 5, -500, even)).toBe(0);
	// Nothing measured (no list on the page): the row stays.
	expect(dragTarget(2, 5, 100, { mids: [], at: 0, top: 0, bottom: 0 })).toBe(2);
});

test('C-ROW-01: rows of mixed height (wrapped titles) count by where they are, not by the dragged row', () => {
	// 320 px wide with wrapped titles: 107, 144 and 244 px rows. The tall one dragged to the top lands 1st, not 2nd.
	const tall = rest([107, 144, 244], 2);
	expect(dragTarget(2, 3, -251, tall)).toBe(0);
	expect(dragTarget(2, 3, -200, tall)).toBe(0);
	expect(dragTarget(2, 3, -100, tall)).toBe(1);
	expect(dragTarget(2, 3, -60, tall)).toBe(2);
	// The short top row dragged down past the 144 px row's middle, but not the tall one's.
	const short = rest([107, 144, 244], 0);
	expect(dragTarget(0, 3, 80, short)).toBe(1);
	expect(dragTarget(0, 3, 200, short)).toBe(1);
	expect(dragTarget(0, 3, 270, short)).toBe(2);
	// A list's DOM place and the turn's index can differ: the step is added to `index`.
	expect(dragTarget(5, 8, -251, tall)).toBe(3);
});

test('C-ROW-01: in a two-up grid (a wide crate) the drop is the row nearest the dragged one, across and down', () => {
	// Seven 300 × 64 px rows in two columns (left at x 150, right at x 470), 70 px a row.
	const xs = [0, 1, 2, 3, 4, 5, 6].map((i) => (i % 2 ? 470 : 150));
	const mids = [0, 1, 2, 3, 4, 5, 6].map((i) => Math.floor(i / 2) * 70 + 32);
	const grid = (at: number) => ({ mids, xs, at, top: mids[at]! - 32, bottom: mids[at]! + 32 });
	// A press and release on a right-column grip with no drag stays put.
	expect(dragTarget(3, 7, 0, grid(3), 0, 0)).toBe(3);
	expect(dragTarget(3, 7, 4, grid(3), 0, -3)).toBe(3);
	// One row down moves two places; one row up from the left column, two places up.
	expect(dragTarget(1, 7, 70, grid(1), 0, 0)).toBe(3);
	expect(dragTarget(4, 7, -70, grid(4), 0, 0)).toBe(2);
	// Sideways to the other column, and diagonally.
	expect(dragTarget(2, 7, 0, grid(2), 0, 320)).toBe(3);
	expect(dragTarget(3, 7, 140, grid(3), 0, -320)).toBe(6);
	// Past the end clamps to the list, and `min` still holds.
	expect(dragTarget(0, 7, 900, grid(0), 0, 0)).toBe(6);
	expect(dragTarget(5, 7, -500, grid(5), 2, 0)).toBe(2);
});
