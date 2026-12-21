// ENC-API-050 (03 D-13): each setup check's state, line and fix from its facts; marks only on a check that is not
// ready; the guest copy; the box warnings; and the checks reaching the snapshot and its room.patch.
import { test, expect } from 'bun:test';
import { boxWarnings, buildChecks, forGuest, type CheckFacts } from '$lib/server/checks/build';
import { buildRoomSnapshot } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import type { Check, CheckId } from '$lib/contract';
import { factsFor, nothingSung, WARMUP } from '../realtime/room-facts';

const T0 = 1_700_000_000_000;

const facts = (over: Partial<CheckFacts> = {}): CheckFacts => ({
	now: T0,
	tvName: 'Living room TV',
	tvAudio: 'ok',
	sound: 'heard',
	joinAddress: 'encore.local:3000',
	joinHttps: true,
	workers: [{ capabilities: ['fetch:ytdlp'], notes: [] }],
	canMake: true,
	typicalMinutes: 2.4,
	recheckAt: null,
	space: { freeBytes: 22.8e9, songs: 400 },
	lastPlayed: { title: 'Valerie' },
	adminName: 'Ruth',
	...over
});
const one = (f: CheckFacts, id: CheckId, marks = new Map()) => buildChecks(f, marks).find((c) => c.id === id)!;

test('all ready: H-04 §8 lines, no fix, the box checks marked, screens kept for the admin and the TV', () => {
	const checks = buildChecks(facts(), new Map());
	expect(checks.map((c) => [c.id, c.state, c.box])).toEqual([
		['tv', 'ready', false],
		['sound', 'ready', false],
		['join', 'ready', true],
		['make', 'ready', true],
		['space', 'ready', true],
		['screens', 'ready', false],
		['test', 'ready', false]
	]);
	expect(checks.map((c) => c.line)).toEqual([
		'Living room TV is showing the party.',
		'You heard the test sound.',
		'Phones on this wifi can open the party.',
		'New songs from online take about 2 min to get ready.',
		'22.8 GB free: room for about 400 more songs.',
		'',
		'Valerie played on the TV with lyrics.'
	]);
	expect(checks.some((c) => c.fix)).toBe(false);
	expect(
		checks.every((c) => c.name === `room.check.${c.id}.name` && c.lastChecked === new Date(T0).toISOString())
	).toBe(true);
});

test('tv: no TV is not ready with Pair the TV, which is the recheck', () => {
	expect(one(facts({ tvName: null }), 'tv')).toMatchObject({
		state: 'not-ready',
		line: 'Open encore.local:3000/tv on the TV, then pair it from Screens.',
		fix: { label: 'Pair the TV', action: 'tv.pair' }
	});
});

test('sound: untested and not heard offer the chime; asked needs you; a locked TV says so to the admin', () => {
	// #5279: before the first chime, no "Did you hear it?" and the fix plays the test sound.
	expect(one(facts({ sound: 'untested' }), 'sound')).toMatchObject({
		state: 'not-ready',
		line: '',
		fix: { label: 'Play the test sound', action: 'sound.test' }
	});
	expect(one(facts({ sound: 'not-heard' }), 'sound')).toMatchObject({
		state: 'not-ready',
		line: 'Did you hear it?',
		fix: { label: 'Play it again', action: 'sound.test' }
	});
	expect(one(facts({ sound: 'untested', tvName: null }), 'sound').line).toBe('');
	expect(one(facts({ sound: 'asked' }), 'sound')).toMatchObject({
		state: 'needs-you',
		line: 'Did you hear it?',
		fix: { label: 'Yes, I heard it', action: 'sound.heard' }
	});
	expect(one(facts({ sound: 'untested', tvAudio: 'locked' }), 'sound').details).toContain('one tap');
	expect(one(facts({ sound: 'heard', tvName: null }), 'sound').state).toBe('not-ready');
	// #5082: with no TV there is nothing to play the chime on, so no Play it again (the route would answer 409).
	expect(one(facts({ sound: 'untested', tvName: null }), 'sound').fix).toBeUndefined();
});

test('join (DL-BLD-55): ready with any address phones can reach; plain http is an admin detail, never red', () => {
	expect(one(facts({ joinAddress: null }), 'join')).toMatchObject({ state: 'not-ready' });
	expect(one(facts({ joinHttps: false }), 'join')).toMatchObject({
		state: 'ready',
		details: 'Phones join over plain http. Some phone features (like buzzing) may not work.'
	});
	expect(one(facts(), 'join').details).toBeUndefined();
});

test('join (#5273): with no address declared, a phone that joined from another machine makes it ready', () => {
	expect(one(facts({ joinAddress: null, remotePhone: true }), 'join').state).toBe('ready');
	expect(one(facts({ joinAddress: null, remotePhone: false }), 'join').state).toBe('not-ready');
});

test('make: no maker, one that cannot make or download is not ready; an unanswered recheck is checking', () => {
	const not = 'Ready songs still play';
	expect(one(facts({ workers: [] }), 'make')).toMatchObject({ state: 'not-ready', line: not });
	expect(one(facts({ canMake: false }), 'make')).toMatchObject({ state: 'not-ready', line: not });
	const gap = { code: 'youtube-gap', text: 'YouTube downloads will fail without ffmpeg' };
	expect(one(facts({ workers: [{ capabilities: ['fetch:ytdlp'], notes: [gap] }] }), 'make')).toMatchObject({
		state: 'not-ready',
		details: gap.text
	});
	expect(one(facts({ workers: [{ capabilities: [], notes: [] }] }), 'make').state).toBe('not-ready');
	expect(one(facts({ recheckAt: T0 - 500 }), 'make').state).toBe('checking');
	expect(one(facts({ recheckAt: T0 - 5_000 }), 'make').state).toBe('ready');
	const answered = facts({
		recheckAt: T0 - 500,
		workers: [{ capabilities: ['fetch:ytdlp'], notes: [], lyricsAt: T0 }]
	});
	expect(one(answered, 'make').state).toBe('ready');
	const lost = { code: 'lyrics-unreachable', text: "Can't reach the lyrics service", detail: 'lrclib: DNS' };
	const slowCpu = facts({
		typicalMinutes: null,
		workers: [{ capabilities: ['fetch:ytdlp'], device: 'cpu', notes: [lost] }]
	});
	expect(one(slowCpu, 'make')).toMatchObject({
		state: 'ready',
		line: 'New songs from online can be made here.',
		details: "Device: cpu. Can't reach the lyrics service (lrclib: DNS)"
	});
});

test('space: under 10 songs of room is not ready; an unmeasured volume is checking', () => {
	expect(one(facts({ space: { freeBytes: 1.9e9, songs: 9 } }), 'space')).toMatchObject({
		state: 'not-ready',
		line: '1.9 GB free'
	});
	expect(one(facts({ space: null }), 'space').state).toBe('checking');
});

test('test (#5275): nothing played tonight is not ready with no fix; it is soft, so Skip for tonight is the way on', () => {
	const row = one(facts({ lastPlayed: null }), 'test');
	expect(row.state).toBe('not-ready');
	expect(row.fix).toBeUndefined();
});

test('marks show only on a check that is not ready; box warnings are the unhidden box problems with a sentence', () => {
	const by = { singerId: 's1' };
	const marks = new Map([
		['make', { hidden: { by, at: T0 }, asked: { by, at: T0 } }],
		['space', { hidden: { by, at: T0 } }],
		['join', { asked: { by, at: T0 } }]
	]);
	const low = facts({ workers: [], space: { freeBytes: 1e9, songs: 3 }, joinAddress: null });
	const checks = buildChecks(low, marks as never);
	const make = checks.find((c) => c.id === 'make')!;
	expect(make.hiddenForRoom).toEqual({ by, at: new Date(T0).toISOString() });
	expect(make.askedAdmin).toEqual({ by, at: new Date(T0).toISOString(), admin: 'Ruth' });
	// DL-BLD-57: with no admin login, the name is null and the client says "the box's admin".
	const noAdmin = buildChecks({ ...low, adminName: null }, marks as never).find((c) => c.id === 'make')!;
	expect(noAdmin.askedAdmin?.admin).toBeNull();
	// `join` has no box sentence; `make` and `space` are hidden for the room.
	expect(boxWarnings(checks, { canMake: false })).toEqual([]);
	const unhidden = buildChecks(low, new Map());
	expect(boxWarnings(unhidden, { canMake: false })).toEqual([
		{ id: 'make', key: 'maker' },
		{ id: 'space', key: 'storage' }
	]);
	// Inside the hub's grace its verdict is still true: the admin's check says no maker, the room hears nothing yet.
	expect(unhidden.find((c) => c.id === 'make')!.state).toBe('not-ready');
	expect(boxWarnings(unhidden, { canMake: true })).toEqual([{ id: 'space', key: 'storage' }]);
	expect(buildChecks(facts(), marks as never).every((c) => !c.hiddenForRoom && !c.askedAdmin)).toBe(true);
});

test('forGuest drops details and nothing else', () => {
	const admin = buildChecks(facts({ joinHttps: false, tvAudio: 'locked', sound: 'untested' }), new Map());
	const guest = forGuest(admin);
	expect(admin.filter((c) => c.details).length).toBeGreaterThan(0);
	expect(guest.every((c) => !('details' in c))).toBe(true);
	expect(guest).toEqual(admin.map(({ details: _, ...rest }) => rest as Check));
});

test('D-01: the snapshot carries the checks and box warnings, and a change is a room.patch', () => {
	const sync = { type: 'queue:sync', entries: [], rev: 0 } as never;
	const playback = { currentEntryId: null, isPlaying: false, positionSec: 0, keyShift: 0, guideLevel: 0 } as never;
	const base = factsFor({
		roomId: 'r',
		code: 'ABCDEF',
		viewer: undefined,
		tvStatus: 'ok' as const,
		now: T0,
		cheers: {} as never,
		started: true,
		canKey: true,
		cap: 20,
		phase: WARMUP,
		recap: nothingSung(0)
	});
	const ready = forGuest(buildChecks(facts(), new Map()));
	const before = buildRoomSnapshot(sync, playback, { ...base, checks: ready, boxWarnings: [] });
	expect(before.room.checks).toEqual(ready);
	const broken = buildChecks(facts({ workers: [] }), new Map());
	const after = buildRoomSnapshot(sync, playback, {
		...base,
		checks: forGuest(broken),
		boxWarnings: boxWarnings(broken, { canMake: false })
	});
	expect(diffSnapshots(before, after)).toContainEqual({
		type: 'room.patch',
		patch: { boxWarnings: [{ id: 'make', key: 'maker' }], checks: forGuest(broken) }
	});
});
