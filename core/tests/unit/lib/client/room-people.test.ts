// C-10 §3, §7: the Here and Away groups' order (the wide room view's), and ENC-NGSET-007 Everyone's one list, its
// rows' second line and their count in line.
import { describe, expect, test } from 'bun:test';
import type { PersonView } from '$lib/party/types';
import { everyoneOf, groupPeople, inLineOf, lineOf } from '$lib/client/room/people';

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

describe('everyoneOf', () => {
	test('settings-people: the host first, then you, then by join time; anyone away last', () => {
		const people = [
			person('sam', '2026-12-05T20:30:00Z'),
			person('jo', '2026-12-05T20:50:00Z'),
			person('maya', '2026-12-05T20:40:00Z', { isHost: true }),
			person('bo', '2026-12-05T20:05:00Z', { away: true, awaySince: '2026-12-05T21:00:00Z' })
		];
		expect(everyoneOf(people, 'jo').map((p) => p.id)).toEqual(['maya', 'jo', 'sam', 'bo']);
	});
});

describe('lineOf', () => {
	const now = Date.parse('2026-12-05T21:22:30Z');
	test('Host, "2 in line", or nothing with no songs in line', () => {
		expect(lineOf(person('maya', '2026-12-05T20:00:00Z', { isHost: true }), 1, now)).toBe('Host');
		expect(lineOf(person('jo', '2026-12-05T20:00:00Z'), 2, now)).toBe('2 in line');
		expect(lineOf(person('sam', '2026-12-05T20:00:00Z'), 0, now)).toBeUndefined();
	});
	test('away for whole minutes since the phone went quiet', () => {
		const ruth = person('ruth', '2026-12-05T20:00:00Z', { away: true, awaySince: '2026-12-05T21:10:00Z' });
		expect(lineOf(ruth, 1, now)).toBe('Away 12 min');
	});
});

describe('inLineOf', () => {
	test("counts turns where they sing or are the partner, only those in the line's order", () => {
		const turn = (singer: string, partner?: string) => ({
			singer: { singerId: singer },
			partner: partner ? { singerId: partner } : null
		});
		const turns = new Map([
			['t1', turn('sam')],
			['t2', turn('jo', 'sam')],
			['t3', turn('jo')],
			['t4', turn('sam')]
		]);
		const party = { lineOrder: ['t1', 't2', 't3'], turns } as unknown as Parameters<typeof inLineOf>[0];
		expect(inLineOf(party, 'sam')).toBe(2);
		expect(inLineOf(party, 'jo')).toBe(2);
	});
});
