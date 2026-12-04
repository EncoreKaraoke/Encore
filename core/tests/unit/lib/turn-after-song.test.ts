// G-24 §7.4: the after-song memo the `/turn` page keeps, what the screen says from it, and your next turn.
import { expect, test } from 'bun:test';
import { afterView, nextTurnOf, watchSong, type Sung } from '$lib/client/turn/afterSong';

const now = { turnId: 'turn-sam', songId: 'valerie' };
const cheers = { people: 3, cheering: ['Jo', 'Priya', 'Mina'] };
const sung: Sung = { turnId: 'turn-sam', songId: 'valerie', title: 'Valerie', people: 3, names: ['Jo', 'Priya'] };

test('while your song plays the page keeps it, with the count and the two newest names', () => {
	expect(watchSong(null, { singing: true, now, title: 'Valerie', cheers }, null)).toEqual({ sung, after: null });
});

test('the stage moving off your song opens the after-song; End my song marks it early', () => {
	const next = { turnId: 'turn-theo', songId: 'mr-brightside' };
	const empty = { people: 0, cheering: [] };
	expect(watchSong(sung, { singing: false, now: next, title: '', cheers: empty }, null).after).toEqual({
		...sung,
		early: false
	});
	expect(watchSong(sung, { singing: false, now: null, title: '', cheers: empty }, 'turn-sam').after?.early).toBe(true);
	expect(watchSong(sung, { singing: false, now: null, title: '', cheers: empty }, 'turn-old').after?.early).toBe(false);
});

test('no song seen playing, or your turn still on stage (it failed), is no after-song', () => {
	const off = { singing: false, now: null, title: '', cheers };
	expect(watchSong(null, off, null)).toEqual({ sung: null, after: null });
	expect(watchSong(sung, { ...off, now }, null)).toEqual({ sung: null, after: null });
});

test('the title and count come from tonight once the server has the song; names never outnumber the count', () => {
	const memo = { ...sung, early: false };
	expect(afterView(memo)).toEqual({ title: 'Valerie', people: 3, names: ['Jo', 'Priya'], more: 1 });
	const tonight = [
		{
			songId: 'valerie',
			song: { id: 'valerie', title: 'Valerie (Live)', artist: 'x', signColour: 'pink' as const },
			cheers: 7
		}
	];
	expect(afterView(memo, tonight)).toEqual({ title: 'Valerie (Live)', people: 7, names: ['Jo', 'Priya'], more: 5 });
	expect(afterView({ ...memo, people: 1 })).toEqual({ title: 'Valerie', people: 1, names: ['Jo'], more: 0 });
	expect(afterView({ ...memo, people: 0, names: [] })).toEqual({ title: 'Valerie', people: 0, names: [], more: 0 });
});

test('your next turn is your first in the line not stepped out, at the server’s place, else its index', () => {
	const turns = new Map([
		['a', { songId: 's1', mine: false, out: false, place: 1 }],
		['b', { songId: 's2', mine: true, out: true, place: 2 }],
		['c', { songId: 's3', mine: true, out: false, place: null }]
	]);
	expect(nextTurnOf(['a', 'b', 'c'], turns)).toEqual({ turnId: 'c', songId: 's3', place: 3 });
	turns.set('c', { songId: 's3', mine: true, out: false, place: 2 });
	expect(nextTurnOf(['a', 'b', 'c'], turns)?.place).toBe(2);
	expect(nextTurnOf(['a'], turns)).toBeNull();
});
