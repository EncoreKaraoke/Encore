// ENC-NGW-001 AT-W-02: the Tonight bar's rounds and your songs' places.
import { expect, test } from 'bun:test';
import { tonightOf } from '../../../../src/lib/client/wide/tonight';

test('splits the line at its round markers and numbers every turn by its place', () => {
	const mine = [false, false, true, false, false, true];
	const rounds = tonightOf(mine, new Map([[3, 2]]));
	expect(rounds.map((r) => r.map((s) => s.place))).toEqual([
		[1, 2, 3],
		[4, 5, 6]
	]);
	const mineAt = rounds.flat().flatMap((s) => (s.mine ? [s.place] : []));
	expect(mineAt).toEqual([3, 6]);
});

test('a marker on the first turn opens no empty round; no markers is one round; an empty line has none', () => {
	expect(tonightOf([true, false], new Map([[0, 1]]))).toEqual([
		[
			{ place: 1, mine: true },
			{ place: 2, mine: false }
		]
	]);
	expect(tonightOf([false, false, false], new Map())).toHaveLength(1);
	expect(tonightOf([], new Map([[0, 1]]))).toEqual([]);
});
