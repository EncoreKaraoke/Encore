// ENC-TVL-602 (T-02 sections 3, 5, 9): the lobby's rules, from a TvSnapshot alone.
import { test, expect } from 'bun:test';
import type { TvSnapshot, TvTurn } from '$lib/contract';
import { t } from '$lib/copy/en-tv';
import {
	boxLineOf,
	groupsOf,
	lineTitle,
	lineTotal,
	lookOf,
	namesOf,
	niceOneOf,
	openDuetOf,
	phaseCardOf,
	signOf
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

test('the line card title counts down the end of the night', () => {
	expect(lineTitle('peak', 4)).toBe('The line');
	expect(lineTitle('late', 4)).toBe('Songs left tonight');
	expect(lineTitle('last-call', 1)).toBe('The last song');
	expect(lineTotal({ turns: [turn('a'), turn('b')], more: 197 })).toBe(199);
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
});

test('the open duet card names its song, and with no song drops the clause, never "for ."', () => {
	expect(t.tv.t02.openDuet.body('Priya', 'Valerie').join('')).toBe(
		'Priya needs a partner for Valerie. Say yes on your phone.'
	);
	expect(t.tv.t02.openDuet.body('Priya', '').join('')).toBe('Priya needs a partner. Say yes on your phone.');
});

test('the phase card: warm-up and late; peak has the ticker instead', () => {
	expect(phaseCardOf('warmup', 8, 0)).toEqual(['Come on in.', ' 8 people are here. Pick an easy one to start.']);
	expect(phaseCardOf('late', 8, 4)).toEqual(['One more?', ' Last call is coming. 4 songs left tonight.']);
	expect(phaseCardOf('last-call', 8, 1)?.[1]).toBe(' Last call: no new songs. This is the last song of the night.');
	expect(phaseCardOf('peak', 8, 4)).toBeNull();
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
		text: 'New songs are on hold. Ready songs still play.'
	});
	expect(boxLineOf([{ id: '1', key: 'box.unknown' }])).toBeNull();
});

test('Up for grabs shows the ideas in threes', () => {
	expect(groupsOf([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
	expect(groupsOf([], 3)).toEqual([]);
});
