import { expect, test } from 'bun:test';
import { deckBumpStep, type DeckRoom } from '$lib/client/turn/deck-bump';

// Proposal 14 on the new screens (#2966 review): losing On deck to someone else is told once, and only then.

// `queued` once its song is ready, `preparing` while it is being made.
const turn = (singer: string, o: { ready?: boolean; mine?: boolean } = {}) => ({
	status: o.ready === false ? ('preparing' as const) : ('queued' as const),
	mine: o.mine ?? false,
	singer: { singerId: singer },
	partner: null
});
const now = { turnId: 't-maya', singer: { singerId: 'maya' }, partner: null };
const room = (turns: [string, ReturnType<typeof turn>][], o: Partial<DeckRoom> = {}) => ({
	lineOrder: turns.map(([id]) => id),
	turns: new Map(turns),
	now,
	meId: 'theo',
	...o
});

test('a song ahead becoming ready takes On deck: Theo is told who goes first, and that he is next', () => {
	const cooking = room([
		['t-ana', turn('ana', { ready: false })],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep(null, cooking, false)).toEqual({ deck: 't-theo', bump: null });
	const made = room([
		['t-ana', turn('ana')],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', made, false)).toEqual({ deck: null, bump: { singerId: 'ana', youreNext: true } });
	// Said once: the next update starts from no deck of mine.
	expect(deckBumpStep(null, made, false).bump).toBeNull();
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

test('not next any more: someone else goes first and Theo is not the song after them', () => {
	const r = room([
		['t-ana', turn('ana')],
		['t-bo', turn('bo')],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', r, false).bump).toEqual({ singerId: 'ana', youreNext: false });
});

test('a turn still being made between counts, as the line’s places do: Theo is not told he is next (#3148)', () => {
	const r = room([
		['t-ana', turn('ana')],
		['t-bo', turn('bo', { ready: false })],
		['t-theo', turn('theo', { mine: true })]
	]);
	expect(deckBumpStep('t-theo', r, false).bump).toEqual({ singerId: 'ana', youreNext: false });
});
