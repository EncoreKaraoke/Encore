import { expect, test } from 'bun:test';
import { sliceOf } from '$lib/client/you/slice';

const row = (id: string, mine = false, title = id) => ({ id, mine, title });

test('AT-YOU-01: a block per song up to your last, yours with their place', () => {
	const line = [row('a'), row('b'), row('c', true, 'Purple Rain'), row('d'), row('e', true, 'Jolene'), row('f')];
	const groups = sliceOf(line, new Map(), []);
	const flat = groups.flat();
	expect(flat.map((b) => b.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
	expect(flat.filter((b) => b.yours).map((b) => [b.title, b.place])).toEqual([
		['Purple Rain', 3],
		['Jolene', 5]
	]);
	expect(flat.at(-1)?.end).toBe(true);
});

test('a gap between rounds, at the round markers', () => {
	const line = [row('a'), row('b', true), row('c'), row('d', true)];
	const groups = sliceOf(line, new Map([[2, 2]]), []);
	expect(groups.map((g) => g.map((b) => b.id))).toEqual([
		['a', 'b'],
		['c', 'd']
	]);
});

test('none of yours and none out: no slice', () => {
	expect(sliceOf([row('a'), row('b')], new Map(), [])).toEqual([]);
});

test('stepped out: the whole line, then your kept songs outlined with no place', () => {
	const groups = sliceOf([row('a'), row('b')], new Map(), [{ id: 'x', title: 'Purple Rain' }]);
	expect(groups.map((g) => g.map((b) => b.id))).toEqual([['a', 'b'], ['x']]);
	expect(groups[1][0]).toMatchObject({ yours: true, held: true, place: null, end: true });
});

test('a label close to the one before drops a line; one far off stays up', () => {
	const line = [row('a'), row('b'), row('c', true, 'Purple Rain'), row('d'), row('e', true, 'Dancing Queen')];
	const far = [...line, ...['f', 'g', 'h', 'i', 'j', 'k'].map((id) => row(id)), row('l', true, 'Jolene')];
	const flat = sliceOf(far, new Map(), []).flat();
	expect(flat.find((b) => b.id === 'c')?.lo).toBe(false);
	expect(flat.find((b) => b.id === 'e')?.lo).toBe(true);
	expect(flat.find((b) => b.id === 'l')?.lo).toBe(false);
});

test('a long label on the first block starts at its left edge; the last one ends at its right', () => {
	const others = ['b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => row(id));
	const flat = sliceOf([row('a', true, 'Bohemian Rhapsody'), ...others, row('z', true, 'Toxic')], new Map(), []).flat();
	expect(flat[0]).toMatchObject({ start: true, end: false });
	expect(flat.at(-1)).toMatchObject({ start: false, end: true, lo: false });
});

test('a third label with no room on either line is left off; the block keeps its name', () => {
	const out = ['Superstition', 'Zombie'].map((title) => ({ id: title, title }));
	const flat = sliceOf(
		[row('a', true, 'Valerie'), row('b', true, 'Total Eclipse of the Heart')],
		new Map(),
		out
	).flat();
	expect(flat.map((b) => [b.lo, b.bare])).toEqual([
		[false, false],
		[true, false],
		[false, true],
		[false, false]
	]);
});

test("#6304: the labels lay out at the column's own block size, so a narrower column drops one a line", () => {
	const others = ['d', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map((id) => row(id));
	const line = [row('a', true, 'Toxic'), row('b'), row('c', true, 'Jolene'), ...others, row('z', true, 'Hi')];
	const jolene = (px: number) => sliceOf(line, new Map(), [], px).flat()[2];
	expect(jolene(26).lo).toBe(false);
	expect(jolene(20).lo).toBe(true);
});

test('the last label, drawn leftwards from its right edge, drops a line clear of the one before', () => {
	const others = ['b', 'c', 'd', 'e'].map((id) => row(id));
	const flat = sliceOf(
		[row('a', true, 'Toxic'), ...others, row('z', true, 'Rolling in the Deep')],
		new Map(),
		[]
	).flat();
	expect(flat.at(-1)).toMatchObject({ end: true, lo: true });
});
