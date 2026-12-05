// C-10 §3, §7: the Here and Away groups' order, and each row's helper; C-11 §5's Tonight value.
import { describe, expect, test } from 'bun:test';
import type { PersonView } from '$lib/party/types';
import { groupPeople, helperOf, tonightOf } from '$lib/client/room/people';

const person = (id: string, joinedAt: string, o: Partial<PersonView> = {}): PersonView =>
	({
		id,
		name: id,
		firstName: id,
		slot: 1,
		here: true,
		away: false,
		isHost: false,
		joinedAt,
		sungTonight: 0,
		...o
	}) as PersonView;
const hm = (iso: string) => iso.slice(11, 16);

describe('groupPeople', () => {
	test('you first, then by join time; away by quiet time; gone people left out', () => {
		const people = [
			person('jo', '2026-12-05T20:30:00Z'),
			person('sam', '2026-12-05T20:50:00Z'),
			person('ana', '2026-12-05T20:10:00Z'),
			person('ruth', '2026-12-05T20:00:00Z', { away: true, here: false, awaySince: '2026-12-05T21:10:00Z' }),
			person('bo', '2026-12-05T20:05:00Z', { away: true, awaySince: '2026-12-05T21:00:00Z' }),
			person('gone', '2026-12-05T20:01:00Z', { here: false })
		];
		const g = groupPeople(people, 'sam');
		expect(g.here.map((p) => p.id)).toEqual(['sam', 'ana', 'jo']);
		expect(g.away.map((p) => p.id)).toEqual(['bo', 'ruth']);
	});
});

describe('helperOf', () => {
	const now = Date.parse('2026-12-05T21:22:30Z');
	test('here since a time, with the songs tonight', () => {
		expect(helperOf(person('ana', '2026-12-05T20:41:00Z', { sungTonight: 3 }), false, now, hm)).toBe(
			'Here since 20:41 · 3 songs tonight'
		);
	});
	test('you, and you as the host', () => {
		expect(helperOf(person('sam', '2026-12-05T20:41:00Z'), true, now, hm)).toBe('You · 0 songs tonight');
		expect(helperOf(person('sam', '2026-12-05T20:41:00Z', { isHost: true }), true, now, hm)).toBe(
			'You · the host · 0 songs tonight'
		);
	});
	test('away for whole minutes since the phone went quiet, singular song', () => {
		const ruth = person('ruth', '2026-12-05T20:00:00Z', {
			away: true,
			awaySince: '2026-12-05T21:10:00Z',
			sungTonight: 1
		});
		expect(helperOf(ruth, false, now, hm)).toBe('Away · phone quiet 12 min · 1 song tonight');
	});
});

describe('tonightOf', () => {
	const now = Date.parse('2026-12-05T21:22:30Z');
	test('anyone else: here since their join time, or away for whole minutes', () => {
		expect(tonightOf(person('priya', '2026-12-05T21:10:00Z'), false, now, hm)).toBe('Here since 21:10');
		const ruth = person('ruth', '2026-12-05T20:00:00Z', { away: true, awaySince: '2026-12-05T21:10:00Z' });
		expect(tonightOf(ruth, false, now, hm)).toBe('Away 12 min');
	});
	test('yourself: Hosting or Here', () => {
		expect(tonightOf(person('sam', '2026-12-05T20:00:00Z', { isHost: true }), true, now, hm)).toBe('Hosting');
		expect(tonightOf(person('sam', '2026-12-05T20:00:00Z'), true, now, hm)).toBe('Here');
	});
});
