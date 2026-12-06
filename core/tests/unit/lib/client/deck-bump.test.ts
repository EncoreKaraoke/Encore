import { expect, test } from 'bun:test';
import { deckBumpStep, type DeckRoom } from '$lib/client/turn/deck-bump';
import { nextUpOf } from '$lib/party/derive';

// Proposal 14 on the new screens (#2966 review): losing On deck to someone else is told once, and only then. On deck is
// the screen's own (`nextUpOf`), so the line and the toast never disagree (#3150).

type Status = 'queued' | 'preparing' | 'picking';
const turn = (singer: string, o: { status?: Status; mine?: boolean } = {}) => ({
	status: o.status ?? ('queued' as Status),
	mine: o.mine ?? false,
	singer: { singerId: singer },
	partner: null,
	songId: `s-${singer}`
});
const now = { turnId: 't-maya', singer: { singerId: 'maya' }, partner: null, songId: 's-maya' };
const room = (turns: [string, ReturnType<typeof turn>][], o: Partial<DeckRoom> = {}) => ({
	lineOrder: turns.map(([id]) => id),
	turns: new Map(turns),
	now,
	meId: 'theo',
	...o
});

test('a song ahead still being made holds On deck: Theo is 2nd, and its becoming ready says nothing (#3150)', () => {
	const cooking = room([
		['t-ana', turn('ana', { status: 'preparing' })],
		['t-theo', turn('theo', { mine: true })]
	]);
	// The screen's On deck is Ana's turn, so Theo's is not: no deck of his to lose.
	expect(nextUpOf(cooking.lineOrder, cooking.turns, now)?.turnId).toBe('t-ana');
	expect(deckBumpStep(null, cooking, false)).toEqual({ deck: null, bump: null });
	const made = room([
		['t-ana', turn('ana')],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep(null, made, false)).toEqual({ deck: null, bump: null });
});

test('a failed song ahead picked again takes On deck back: Theo is told who goes first, and that he is next', () => {
	const held = room([
		['t-ana', turn('ana', { status: 'picking' })],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep(null, held, false)).toEqual({ deck: 't-theo', bump: null });
	const picked = room([
		['t-ana', turn('ana', { status: 'preparing' })],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', picked, false)).toEqual({ deck: null, bump: { singerId: 'ana', youreNext: true } });
	// Said once: the next update starts from no deck of mine.
	expect(deckBumpStep(null, picked, false).bump).toBeNull();
});

test('nothing is said for a move this phone made, a turn that started or left, or while you sing', () => {
	const made = room([
		['t-ana', turn('ana')],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', made, true).bump).toBeNull();
	expect(deckBumpStep('t-theo', room([['t-ana', turn('ana')]]), false).bump).toBeNull();
	expect(deckBumpStep('t-theo', { ...made, now: null }, false).bump).toBeNull();
	expect(deckBumpStep('t-theo', { ...made, meId: 'maya' }, false).bump).toBeNull();
});

test('a turn still being made between counts, as the line’s places do: Theo is not told he is next (#3148)', () => {
	const r = room([
		['t-ana', turn('ana')],
		['t-bo', turn('bo', { status: 'preparing' })],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', r, false).bump).toEqual({ singerId: 'ana', youreNext: false });
});

test('not next any more: someone else goes first and Theo is not the song after them', () => {
	const r = room([
		['t-ana', turn('ana')],
		['t-bo', turn('bo')],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', r, false).bump).toEqual({ singerId: 'ana', youreNext: false });
});

test('who follows is read with the bumping turn on stage: Maya, singing now, is free again by then', () => {
	const r = room([
		['t-ana', turn('ana')],
		['t-maya-2', { ...turn('maya'), songId: 's-maya-2' }],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', r, false).bump).toEqual({ singerId: 'ana', youreNext: false });
});
