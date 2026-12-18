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

test('G-22-AT-13 (#5675, DL-OWN-27): "you\'re Nth" counts every turn ahead, a later round\'s too', () => {
	// Jo's 2nd song, moved up by the host, sits ahead of Sam: 4th, with 3 rows before.
	const turns = new Map([
		['jo', row(false, 1)],
		['priya', row(false, 2)],
		['jo2', row(false, null)],
		['sam', row(true, 4, 9)]
	]);
	expect(waitingOf(['jo', 'priya', 'jo2', 'sam'], turns)).toEqual({
		turnId: 'sam',
		place: 4,
		etaMin: 9,
		before: [
			{ id: 'jo', place: 1 },
			{ id: 'priya', place: 2 },
			{ id: 'jo2', place: 3 }
		]
	});
	// Your only song waiting is a later round's (your first is on stage): it is still your place in line.
	const later = new Map([['jo', row(false, 1)]]).set('sam', row(true, null));
	expect(waitingOf(['jo', 'sam'], later)?.place).toBe(2);
});

test('a stepped-out turn is not waiting', () => {
	expect(waitingOf(['sam'], new Map([['sam', row(true, null, null, true)]]))).toBeNull();
	expect(waitingOf([], new Map())).toBeNull();
});
