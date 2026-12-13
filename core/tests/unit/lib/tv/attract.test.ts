import { expect, test } from 'bun:test';
import type { RoomSnapshot, TvSnapshot } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import type { STATES } from '$lib/server/dev/fixture-registry';
import { buildTvSnapshot } from '$lib/server/tv/tv-snapshot';
import { arrival, attractCopy, attractState, liveLine, lit } from '$lib/tv/screens/attract';
import { personIn } from '$lib/tv/person';
import { markName, nameParts } from '$lib/tv/names';

// T-01 Attract (§5, §9, §12): each state from the TV snapshot and the screen's two holds, and the live line by
// headcount. The page half (the holds' timing, layout, budgets) is tests/playwright/specs/tv/T-01.spec.ts.

const NOW = Date.parse('2026-12-05T19:30:00Z');
const NONE = { newcomer: null, oldCode: null };
/** A fixture moment and state, as the hub sends it to a TV (#2587). */
function tvAt(at: 'doors' | 'theo' | 'crowd3' | 'crowd8', state?: keyof typeof STATES, people?: string): TvSnapshot {
	const f = buildFixture(
		{ at, states: state ? [state] : [], overrides: people ? { people: people as '0' | '1' | '8' } : {} },
		NOW
	);
	return buildTvSnapshot(f.snapshot as unknown as RoomSnapshot, {
		now: NOW,
		screen: { id: 'tv', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
		joinOrigin: 'http://192.168.1.20:3000',
		typed: () => 'encore.local',
		stage: () => ({ stemsUrl: '', lyricsUrl: '' }),
		...(f.tv.previousCode && { previousCode: f.tv.previousCode }),
		scene: { ...(f.tv.boxReady === false && { boxReady: false }) }
	});
}

test('§5: the box starting wins, then full, then a code change, then a newcomer', () => {
	expect(attractState(tvAt('doors'), NONE)).toBe('default');
	expect(attractState(tvAt('doors', 'T-01/waiting'), { newcomer: 'theo', oldCode: 'PINE42' })).toBe('waiting');
	expect(attractState(tvAt('doors', 'T-01/full'), { newcomer: 'theo', oldCode: 'PINE42' })).toBe('full');
	expect(attractState(tvAt('doors'), { newcomer: 'theo', oldCode: 'PINE42' })).toBe('expired');
	expect(attractState(tvAt('doors', 'T-01/joined'), { newcomer: 'theo', oldCode: null })).toBe('joined');
	expect(['default', 'joined'].map((s) => lit(s as 'default'))).toEqual([true, true]);
	expect(['waiting', 'expired', 'full'].map((s) => lit(s as 'full'))).toEqual([false, false, false]);
});

test("§9: each state its hero, address and live line; the cap is the server's", () => {
	const doors = tvAt('doors');
	expect(attractCopy(doors, 'default')).toEqual({
		hero: 'Scan to sing',
		address: ['Or go to ', 'encore.local', ' and enter'],
		live: 'Alex is setting up'
	});
	expect(attractCopy(tvAt('doors', 'T-01/waiting'), 'waiting')).toMatchObject({
		hero: 'Almost ready',
		address: ['Go to ', 'encore.local', ' and enter'],
		live: 'Starting up'
	});
	expect(attractCopy(doors, 'expired')).toMatchObject({ hero: 'New code coming', live: 'Joined phones stay in' });
	const full = tvAt('doors', 'T-01/full');
	expect(attractCopy(full, 'full')).toMatchObject({
		hero: 'The party is full',
		address: ['When a spot opens, go to ', 'encore.local', ' and enter'],
		live: '20 phones in'
	});
});

test('#5273: with no address phones can open, no "go to" line, and the default hero asks for no scan', () => {
	const doors = tvAt('doors');
	const lone = { ...doors, room: { ...doors.room, address: null, qrSvg: null, joinUrl: null } };
	expect(attractCopy(lone, 'default')).toMatchObject({ hero: 'Almost ready', address: ['', '', ''] });
	expect(attractCopy(lone, 'full').hero).toBe('The party is full');
});

test('§5, §12: the live line by headcount, the duet first and the line', () => {
	expect(liveLine(tvAt('doors', undefined, '0'))).toBe('Be the first in.');
	expect(liveLine(tvAt('doors'))).toBe('Alex is setting up');
	// DL-BLD-152: the T-01 fixtures' live lines; T-01 never has a song on stage.
	expect(liveLine(tvAt('theo', 'T-01'))).toBe('8 here - Jo sings first');
	expect(liveLine(tvAt('crowd3', 'T-01'))).toBe('3 here - Bartholomew sings first');
	const theo = tvAt('theo');
	// A song on stage is ignored: never "is singing".
	expect(theo.now).not.toBeNull();
	expect(liveLine(theo)).toBe(liveLine({ ...theo, now: null }));
	expect(liveLine(theo)).not.toContain('singing');
	const queued = { ...theo, now: null };
	expect(liveLine(queued)).toBe(
		`${theo.here.count} here - ${personIn(theo, theo.line.turns[0]!.singer.singerId)!.firstName} sings first`
	);
	// #5271 nit 3: a duet first in line names both singers.
	const lead = theo.line.turns[0]!;
	const duetFirst = {
		...queued,
		people: { ...theo.people, jo: { firstName: 'Jo', slot: 4 as const } },
		line: { ...queued.line, turns: [{ ...lead, partner: { singerId: 'jo' } }, ...queued.line.turns.slice(1)] }
	};
	expect(liveLine(duetFirst)).toBe(
		`${theo.here.count} here - ${personIn(theo, lead.singer.singerId)!.firstName} & Jo sing first`
	);
	expect(liveLine({ ...queued, line: { turns: [], more: 0 } })).toBe(
		`${theo.here.count} here - pick a song on your phone`
	);
});

test('#5006: a name not in `people` drops its clause; each name can be marked for its <bdi>', () => {
	const theo = tvAt('theo');
	const n = theo.here.count;
	// The singer missing: the pick line, never "8 here -  sings first".
	expect(liveLine({ ...theo, people: {} })).toBe(`${n} here - pick a song on your phone`);
	// The partner missing: the solo line.
	const [first, ...rest] = theo.line.turns;
	const gone = { ...theo, line: { ...theo.line, turns: [{ ...first!, partner: { singerId: 'gone' } }, ...rest] } };
	expect(liveLine(gone)).toBe(`${n} here - Jo sings first`);
	const doors = tvAt('doors');
	expect(liveLine({ ...doors, people: {} })).toBe('1 here - pick a song on your phone');
	// Marked, each name splits back out as a part of its own.
	expect(nameParts(liveLine(theo, markName))).toEqual([`${n} here - `, 'Jo', ' sings first']);
});

test('the joined state names the newest arrival, the host chip names the host', () => {
	const joined = tvAt('doors', 'T-01/joined');
	expect(personIn(joined, joined.here.newest[0]?.singerId)).toMatchObject({ firstName: 'Theo', slot: 3 });
	expect(personIn(joined, 'nobody')).toBeNull();
	expect(personIn(joined, undefined)).toBeNull();
});

test('#5002: Joined greets a new arrival only, never the newest leaving or the first paint', () => {
	const here = (...ids: string[]) => ids.map((singerId) => ({ singerId }));
	expect(arrival(undefined, here('a'))).toBeNull();
	expect(arrival(['a'], here('b', 'a'))).toBe('b');
	// B leaves: A is newest again, but was already here.
	expect(arrival(['b', 'a'], here('a'))).toBeNull();
	// B comes back: a new arrival again.
	expect(arrival(['a'], here('b', 'a'))).toBe('b');
	expect(arrival(['a'], here())).toBeNull();
});

test('#2959: every T-01 state is the room before its first song, even at a moment with a song on stage', () => {
	for (const state of ['T-01', 'T-01/joined', 'T-01/expired', 'T-01/full'] as const) {
		const tv = tvAt('theo', state);
		expect([state, tv.scene, tv.now]).toEqual([state, 'attract', null]);
	}
	expect(tvAt('theo', 'T-01/waiting').now).toBeNull();
});
