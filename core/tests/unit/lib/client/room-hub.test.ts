// C-01 §4: the host card's three variants, as hub.ts reads them off the party.
import { describe, expect, test } from 'bun:test';
import type { HostState } from '$lib/contract';
import { hostCardOf, hostNow, hostRowOf, locksOf } from '$lib/client/room/hub';
import { hostStateOf } from '$lib/client/drawer/controls';
import { SEP } from '$lib/copy/sep';

describe('hostRowOf (the Host row, hub and split view)', () => {
	test('yours is Host controls and opens the page; someone else’s and nobody’s open C-22', () => {
		expect(hostRowOf({ kind: 'me' }, 2)).toEqual({
			label: 'Host controls',
			helper: '2 locked',
			icon: 'host',
			mine: true
		});
		// C-01 §4: no helper with nothing locked, and none on Take host; the next page says what it does.
		expect(hostRowOf({ kind: 'me' }, 0).helper).toBeUndefined();
		expect(hostRowOf({ kind: 'other', name: 'Alex', quiet: true }, 1)).toEqual({
			label: 'Alex is the host',
			helper: `1 room control locked${SEP}phone quiet`,
			icon: 'lock',
			mine: false
		});
		expect(hostRowOf({ kind: 'none' }, 0)).toEqual({ label: 'Take host', icon: 'host', mine: false });
	});
});

const NOW = Date.parse('2026-12-04T21:40:00Z');
const host = (o: Partial<HostState> = {}): HostState => ({
	by: { singerId: 'alex' },
	since: '2026-12-04T20:00:00Z',
	locks: [],
	all: false,
	...o
});
const nameOf = () => 'Alex';

describe('hostCardOf', () => {
	test('no host, you, someone else', () => {
		expect(hostCardOf(null, 'me', nameOf, NOW)).toEqual({ kind: 'none' });
		expect(hostCardOf(host({ by: { singerId: 'me' } }), 'me', nameOf, NOW)).toEqual({
			kind: 'me',
			line: 'Nothing locked'
		});
		expect(hostCardOf(host({ by: { singerId: 'me' }, locks: ['skip', 'line'] }), 'me', nameOf, NOW)).toMatchObject({
			line: '2 locked'
		});
	});

	test('someone else: the locks in ROOM_CONTROLS order, everything, or nothing; Ask asks about the first lock', () => {
		const some = hostCardOf(host({ locks: ['settings', 'skip'] }), 'me', nameOf, NOW);
		expect(some).toMatchObject({
			kind: 'other',
			title: 'Alex is the host',
			line: 'Locked: skip, turns and TV look',
			ask: 'skip',
			quiet: ''
		});
		expect(hostCardOf(host(), 'me', nameOf, NOW)).toMatchObject({ line: 'Nothing locked', ask: 'host' });
		expect(hostCardOf(host({ all: true }), 'me', nameOf, NOW)).toMatchObject({ line: 'Everything locked' });
	});

	test('DL-BLD-318: a host who locked only Key and guide shows it, and Ask asks about it', () => {
		expect(hostCardOf(host({ locks: ['sound'] }), 'me', nameOf, NOW)).toMatchObject({
			line: 'Locked: key and guide',
			ask: 'sound'
		});
		expect(hostCardOf(host({ by: { singerId: 'me' }, locks: ['sound'] }), 'me', nameOf, NOW)).toMatchObject({
			line: '1 locked'
		});
	});

	test('a quiet host: whole minutes until the locks lift, counting down', () => {
		const away = { since: '2026-12-04T21:30:00Z', opensAt: new Date(NOW + 5 * 60_000).toISOString() };
		expect(hostCardOf(host({ away }), 'me', nameOf, NOW)).toMatchObject({
			quiet: 'Locks lift in 5 min'
		});
		expect(hostCardOf(host({ away }), 'me', nameOf, NOW + 60_000)).toMatchObject({
			quiet: 'Locks lift in 4 min'
		});
	});

	test('a quiet host past opensAt: no countdown, nothing locked (#4935)', () => {
		const away = { since: '2026-12-04T21:30:00Z', opensAt: new Date(NOW).toISOString() };
		expect(hostCardOf(host({ away, all: true }), 'me', nameOf, NOW)).toMatchObject({
			kind: 'other',
			quiet: '',
			line: 'Nothing locked'
		});
	});

	test('past opensAt, Ask asks about being the host, not a lock that has lifted (#5018)', () => {
		const away = { since: '2026-12-04T21:30:00Z', opensAt: new Date(NOW).toISOString() };
		expect(hostCardOf(host({ away, locks: ['skip'] }), 'me', nameOf, NOW)).toMatchObject({ ask: 'host' });
		expect(hostCardOf(host({ away, locks: ['skip'] }), 'me', nameOf, NOW - 1)).toMatchObject({ ask: 'skip' });
	});

	test('locksOf: all 10 under Lock everything, Key and guide included (DL-BLD-318)', () => {
		expect(locksOf(host({ all: true }))).toHaveLength(10);
		expect(locksOf(host({ locks: ['sound'] }))).toEqual(['sound']);
		expect(locksOf(null)).toEqual([]);
	});
});

describe('hostNow (#5018: the Host row and card read the host as it stands now)', () => {
	const away = { since: '2026-12-04T21:30:00Z', opensAt: new Date(NOW).toISOString() };

	test('before opensAt the quiet host is as the room has them', () => {
		const h = host({ away, locks: ['skip'], all: true });
		expect(hostNow(h, NOW - 1)).toBe(h);
		expect(hostNow(null, NOW)).toBeNull();
		expect(hostNow(host(), NOW)).toEqual(host());
	});

	test('from opensAt they keep host with nothing locked and no quiet phone', () => {
		const h = hostNow(host({ away, locks: ['skip', 'line'], all: true }), NOW);
		expect(h).toMatchObject({ by: { singerId: 'alex' }, locks: [], all: false, away: undefined });
		expect(locksOf(h)).toEqual([]);
	});

	test("someone else's Host row after the lift: nothing locked, no quiet suffix", () => {
		const h = hostNow(host({ away, all: true }), NOW);
		const row = hostRowOf(
			hostStateOf(h, 'me', () => 'Alex'),
			locksOf(h).length
		);
		expect(row.helper).not.toContain('quiet');
		expect(row.helper).toBe(hostRowOf({ kind: 'other', name: 'Alex', quiet: false }, 0).helper);
	});
});
