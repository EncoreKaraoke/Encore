// S-10 (D-12, D-13): when the maker is off, and which turns Can't make songs lists, whose, in line order.
import { expect, test } from 'bun:test';
import { cantMakeRows, makerOff } from '$lib/client/cantmake/cantmake';

const turn = (id: string, status: string, singer: string, extra: Record<string, unknown> = {}) => ({
	id,
	status: status as never,
	mine: false,
	songId: `s-${id}`,
	singer: { singerId: singer },
	partner: null,
	...extra
});
const names: Record<string, string> = { me: 'Sam', p: 'Priya', m: 'Mina' };
const nameOf = (id: string) => names[id] ?? '';

test('the maker is off only while the warnings carry the `maker` key (the server’s `make` check)', () => {
	expect(makerOff([{ id: 'make', key: 'maker' }])).toBe(true);
	expect(makerOff([{ id: 'space', key: 'storage' }])).toBe(false);
	expect(makerOff([])).toBe(false);
	expect(makerOff(undefined)).toBe(false);
});

test('off: the held turns in line order, yours as "Your song", a duet as both names', () => {
	const turns = new Map(
		[
			turn('a', 'held', 'me', { mine: true }),
			turn('b', 'queued', 'p'),
			turn('c', 'held', 'p', { partner: { singerId: 'm' } }),
			turn('d', 'preparing', 'p')
		].map((x) => [x.id, x])
	);
	const rows = cantMakeRows({ off: true, lineOrder: ['c', 'b', 'a', 'd'], turns, nameOf });
	expect(rows.map((r) => [r.turnId, r.owner])).toEqual([
		['c', "Priya and Mina's song"],
		['a', 'Your song']
	]);
});

test('made again: every turn still being made, held or preparing, and none once they are queued (#5323)', () => {
	const turns = new Map(
		[turn('a', 'preparing', 'p'), turn('b', 'queued', 'p'), turn('c', 'held', 'p')].map((x) => [x.id, x])
	);
	const ids = () => cantMakeRows({ off: false, lineOrder: ['a', 'b', 'c'], turns, nameOf }).map((r) => r.turnId);
	expect(ids()).toEqual(['a', 'c']);
	turns.set('a', turn('a', 'queued', 'p'));
	turns.set('c', turn('c', 'queued', 'p'));
	expect(ids()).toEqual([]);
});
