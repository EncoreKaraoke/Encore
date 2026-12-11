// ENC-TVL-602 (T-02 sections 3, 5, 9): the lobby's rules, from a TvSnapshot alone.
import { test, expect } from 'bun:test';
import type { TvIdeaWhy, TvSnapshot, TvTurn } from '$lib/contract';
import { t } from '$lib/copy/en-tv';
import {
	boxLineOf,
	groupsOf,
	ideaWhyOf,
	lineTotal,
	lookOf,
	namesOf,
	niceOneOf,
	openDuetOf,
	phaseCardOf,
	rotationOf,
	signOf,
	thenTotal
} from '$lib/tv/lobby/lobby';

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
	...over
});
const last = { turnId: 't0', songId: 's0', singer: { singerId: 'theo' }, endedAt: '2026-12-04T20:00:00.000Z' };

test('the phase look: late at last call is its own look', () => {
	expect(lookOf('warmup', false)).toBe('warmup');
	expect(lookOf('peak', true)).toBe('peak');
	expect(lookOf('late', false)).toBe('late');
	expect(lookOf('late', true)).toBe('last-call');
});

test('signs (section 5, test 6): UP NEXT with someone next, else OPEN; late none; LAST CALL at last call', () => {
	expect(signOf('peak', turn('a'))).toBe('up-next');
	expect(signOf('peak', null)).toBe('open');
	expect(signOf('warmup', null)).toBe('open');
	expect(signOf('warmup', turn('a'))).toBe('up-next');
	expect(signOf('late', turn('a'))).toBeNull();
	expect(signOf('last-call', turn('a'))).toBe('last-call');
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

test('one Rotator: ideas and facts take turns, then the rest of the longer list (DL-OWN-23)', () => {
	const fact = (title: string) => ({ key: 'last' as const, songId: title, title });
	expect(rotationOf([1, 2, 3], [fact('x')])).toEqual([{ idea: 1 }, { fact: fact('x') }, { idea: 2 }, { idea: 3 }]);
	expect(rotationOf([], [fact('x'), fact('y')])).toEqual([{ fact: fact('x') }, { fact: fact('y') }]);
	expect(rotationOf([], [])).toEqual([]);
});

test('the hero names both of a duet; an unknown person reads as nothing', () => {
	expect(namesOf(turn('a', { partner: { singerId: 'mina' } }), people)).toBe('Priya & Mina');
	expect(namesOf(turn('a'), people)).toBe('Priya');
	expect(namesOf(turn('a', { singer: { singerId: 'ghost' } }), people)).toBe('');
});

test('"Nice one" only after a song that ended normally (R4C-11, test 7)', () => {
	expect(niceOneOf({ ...last, skipped: false }, people)).toBe('Nice one, Theo');
	expect(niceOneOf({ ...last, skipped: true }, people)).toBeNull();
	expect(niceOneOf(undefined, people)).toBeNull();
	expect(niceOneOf({ ...last, partner: { singerId: 'mina' }, skipped: false }, people)).toBe('Nice one, Theo & Mina');
});

test('an open duet takes the idea card place, never at last call', () => {
	const line = [turn('a'), turn('b', { openDuet: true })];
	expect(openDuetOf(line, 'peak')?.id).toBe('b');
	expect(openDuetOf(line, 'last-call')).toBeNull();
	expect(openDuetOf([turn('a')], 'peak')).toBeNull();
	// #3856: a duet someone already joined needs no partner.
	const joined = turn('c', { openDuet: true, partner: { singerId: 'mina' } });
	expect(openDuetOf([joined, turn('b', { openDuet: true })], 'peak')?.id).toBe('b');
	expect(openDuetOf([joined], 'peak')).toBeNull();
});

test('the open duet card names its song, and with no song drops the clause, never "for ."', () => {
	// The owner's words (#5006 ruling 3).
	expect(t.tv.t02.openDuet.title).toBe('Open: anyone?');
	// #5040: the song and the instruction are parts of their own, so the card clamps only the song.
	expect(t.tv.t02.openDuet.body('Priya', 'Valerie')).toEqual({
		who: 'Priya',
		ask: ' needs a partner for',
		song: 'Valerie.',
		say: 'Say yes on your phone.'
	});
	expect(t.tv.t02.openDuet.body('Priya', '')).toEqual({
		who: 'Priya',
		ask: ' needs a partner.',
		song: '',
		say: 'Say yes on your phone.'
	});
});

test('the phase card: warm-up and late; peak has the ticker instead', () => {
	expect(phaseCardOf('warmup', 0)).toEqual(['Come on in.', ' Pick an easy one.']);
	expect(phaseCardOf('late', 4)).toEqual(['One more?', ' Last call soon. 4 songs left.']);
	expect(phaseCardOf('late', 1)?.[1]).toBe(' Last call soon. Last song.');
	expect(phaseCardOf('last-call', 1)?.[1]).toBe(' No new songs. Last song.');
	expect(phaseCardOf('last-call', 3)?.[1]).toBe(' No new songs. 3 songs left.');
	// #4078: an empty line counts nothing.
	expect(phaseCardOf('late', 0)?.[1]).toBe(' Last call soon.');
	expect(phaseCardOf('last-call', 0)?.[1]).toBe(' No new songs.');
	expect(phaseCardOf('peak', 4)).toBeNull();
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

test('Up for grabs shows the ideas in threes', () => {
	expect(groupsOf([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
	expect(groupsOf([], 3)).toEqual([]);
});

// #4302: an idea card's first line says why the song is there (T-02 section 3), but only when the ideas' reasons
// differ: the same line on every card repeats itself and costs a card (less text).
test('the ideas say why they are offered only when their reasons differ', () => {
	const loved = { why: 'roomLoves' as const };
	expect(ideaWhyOf(loved, [loved, loved, loved])).toBeUndefined();
	expect(ideaWhyOf(loved, [loved])).toBeUndefined();
	// A second reason, which no pick gives yet: the copy has it (`tv.idea.why.slow`).
	const slow = { why: 'slow' as unknown as TvIdeaWhy };
	const why = ideaWhyOf(loved, [loved, slow]);
	expect(why).toBe('The room loves');
	expect(ideaWhyOf(slow, [loved, slow])).toBe('Something slow');
	expect(why).not.toBe(t.tv.t02.upForGrabs);
	expect(why!.length).toBeLessThanOrEqual(16);
});
