// The line between songs, from a TvSnapshot alone (T-02, T-13 and the header read these).
import { test, expect } from 'bun:test';
import type { TvSnapshot, TvTurn } from '$lib/contract';
import { boxLineOf, groupsOf, lineTotal, namesOf, thenTotal } from '$lib/tv/lobby/lobby';

const people: TvSnapshot['people'] = {
	priya: { firstName: 'Priya', slot: 2 },
	mina: { firstName: 'Mina', slot: 3 },
	theo: { firstName: 'Theo', slot: 1 }
};
const turn = (id: string, over: Partial<TvTurn> = {}): TvTurn => ({
	id,
	singer: { singerId: 'priya' },
	partner: null,
	songId: 's',
	place: 1,
	round: 1,
	...over
});

test('the "Then" card counts the turns after the hero (DL-BLD-168)', () => {
	const line = { turns: [turn('a'), turn('b')], more: 197 };
	expect(lineTotal(line)).toBe(199);
	expect(thenTotal(line, 'a')).toBe(198);
	// Nobody ready: no hero, so every turn is "Then"'s; a hero not in the line takes nothing off.
	expect(thenTotal(line, undefined)).toBe(199);
	expect(thenTotal(line, 'z')).toBe(199);
	expect(thenTotal({ turns: [turn('a')], more: 0 }, 'a')).toBe(0);
});

test('the hero names both of a duet; an unknown person reads as nothing', () => {
	expect(namesOf(turn('a', { partner: { singerId: 'mina' } }), people)).toBe('Priya & Mina');
	expect(namesOf(turn('a'), people)).toBe('Priya');
	expect(namesOf(turn('a', { singer: { singerId: 'ghost' } }), people)).toBe('');
});

test('the box line: the maker first, words this build knows, no alarm', () => {
	expect(boxLineOf([])).toBeNull();
	expect(boxLineOf([{ id: '1', key: 'box.storage' }])?.key).toBe('storage');
	expect(
		boxLineOf([
			{ id: '1', key: 'box.storage' },
			{ id: '2', key: 'box.maker' }
		])
	).toEqual({
		key: 'maker',
		text: 'New songs on hold'
	});
	expect(boxLineOf([{ id: '1', key: 'box.unknown' }])).toBeNull();
});

test('groups of a fixed size, the last one short', () => {
	expect(groupsOf([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
	expect(groupsOf([], 3)).toEqual([]);
});
