// C-SHELF-03: each shelf learns which of its songs a shelf higher on the page already showed.
import { expect, test } from 'bun:test';
import { seenAbove } from '$lib/components/enc/shelf/seen';

const shelf = (...ids: string[]) => ({ songs: ids.map((id) => ({ id })) });

test('each shelf sees only the ids of the shelves above it, in page order', () => {
	const seen = seenAbove([shelf('a', 'b'), shelf('b', 'c'), shelf('a', 'd'), shelf()]);
	expect(seen.map((s) => [...s].sort())).toEqual([[], ['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd']]);
});

test('no shelves, no sets', () => {
	expect(seenAbove([])).toEqual([]);
});
