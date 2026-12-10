// G-22 §7: your first turn waiting in the line, its place, and the turns before it.
import { expect, test } from 'bun:test';
import { lineSpotOf, waitingOf } from '$lib/client/turn/waiting';

const row = (mine: boolean, place: number | null, etaMin: number | null = null, out = false) => ({
	mine,
	place,
	etaMin,
	out
});

test('#5134 (G-28 §3): a round-2 invite has no server place, so its spot is its index in the line', () => {
	const turns = new Map([
		['jo', row(false, 1)],
		['priya', row(false, 2)],
		['out', row(false, null, null, true)],
		['islands', row(false, null)]
	]);
	const order = ['jo', 'priya', 'out', 'islands'];
	expect(lineSpotOf(order, turns, 'priya')).toBe(2);
	expect(lineSpotOf(order, turns, 'islands')).toBe(3);
	expect(lineSpotOf(order, turns, 'gone')).toBeNull();
});

test('your first waiting turn, at the server’s place and ETA, with the turns before it', () => {
	const turns = new Map([
		['jo', row(false, 1)],
		['priya', row(false, 2)],
		['sam', row(true, 3, 12)],
		['kai', row(false, 4)],
		['sam2', row(true, 5)]
	]);
	expect(waitingOf(['jo', 'priya', 'sam', 'kai', 'sam2'], turns)).toEqual({
		turnId: 'sam',
		place: 3,
		etaMin: 12,
		before: [
			{ id: 'jo', place: 1 },
			{ id: 'priya', place: 2 }
		]
	});
});

test('a later-round turn (no place) or a stepped-out one is not waiting', () => {
	const turns = new Map([
		['jo', row(false, 1)],
		['sam', row(true, null)]
	]);
	expect(waitingOf(['jo', 'sam'], turns)).toBeNull();
	expect(waitingOf(['sam'], new Map([['sam', row(true, null, null, true)]]))).toBeNull();
	expect(waitingOf([], new Map())).toBeNull();
});
