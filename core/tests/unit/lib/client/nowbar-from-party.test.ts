import { expect, test } from 'bun:test';
import { myStatusOf } from '$lib/party/derive';
import {
	afterMineOf,
	beatMsOf,
	dotOf,
	hintOf,
	hintPage,
	mySongOf,
	nowViewOf,
	opensAt,
	soundOffFor,
	toFixOf,
	tvOf
} from '$lib/client/nowbar/from-party';
import { playheadSec } from '$lib/playhead';
import { pill } from '$lib/client/nowbar/pill';
import { t } from '$lib/copy';
import type { Now, Turn } from '$lib/contract';

// ENC-NOW-118 (G-18 §4, §5, §7): what the Now bar reads off the party store.

const T0 = Date.parse('2026-12-04T21:00:00Z');
const now = (over: Partial<Now> = {}): Now => ({
	turnId: 't-on',
	singer: { singerId: 's-theo' },
	partner: null,
	songId: 'm1',
	state: 'playing',
	startedAt: '2026-12-04T20:58:00Z',
	positionSec: 30,
	positionAt: '2026-12-04T21:00:00Z',
	durationSec: 200,
	keyShift: 0,
	guideLevel: null,
	lyricsUrl: null,
	canKey: false,
	...over
});
const turn = (over: Partial<Turn>): Pick<Turn, 'mine' | 'out' | 'place' | 'etaMin'> => ({
	mine: false,
	out: false,
	place: null,
	etaMin: null,
	...over
});
const me = { singerId: 's-me' };

test('myStatusOf: in line with the server’s place and eta; 1st is next; a later round’s turn uses its index', () => {
	const turns = new Map([
		['a', turn({ place: 1 })],
		['b', turn({ place: 2 })],
		['c', turn({ mine: true, place: 3, etaMin: 10 })]
	]);
	expect(myStatusOf({ me, now: now(), turns, lineOrder: ['a', 'b', 'c'] }, T0)).toEqual({
		kind: 'in-line',
		place: 3,
		etaMin: 10
	});
	const first = new Map([['c', turn({ mine: true, place: 1, etaMin: 3 })]]);
	expect(myStatusOf({ me, now: now(), turns: first, lineOrder: ['c'] }, T0)).toEqual({
		kind: 'next',
		place: 1,
		etaMin: 3
	});
	const ready = new Map([['c', { ...turn({ mine: true, place: 1 }), ready: true }]]);
	expect(myStatusOf({ me, now: now(), turns: ready, lineOrder: ['c'] }, T0)).toMatchObject({
		kind: 'next',
		ready: true
	});
	const later = new Map([
		['a', turn({ place: 1 })],
		['c', turn({ mine: true, place: null })]
	]);
	expect(myStatusOf({ me, now: now(), turns: later, lineOrder: ['a', 'c'] }, T0)).toMatchObject({ place: 2 });
});

test("myStatusOf: your next turn's song can't be made (failed) or waits for a maker (held), and says which", () => {
	for (const status of ['failed', 'held', 'preparing'] as const) {
		const turns = new Map([['c', { ...turn({ mine: true, place: 1 }), status }]]);
		const s = myStatusOf({ me, now: now(), turns, lineOrder: ['c'] }, T0);
		expect(s.problem).toBe(status === 'preparing' ? undefined : status);
	}
});

test('#4789: a picking turn in 1st place is never You’re next; the turn behind it, which plays next, is', () => {
	// Ana's song failed tonight: her turn keeps 1st place while she picks another, and the server plays Theo's.
	const line = (mine: 'a' | 'b') =>
		new Map([
			['a', { ...turn({ mine: mine === 'a', place: 1, etaMin: 1 }), status: 'picking' as const }],
			['b', { ...turn({ mine: mine === 'b', place: 2, etaMin: 4 }), status: 'queued' as const }]
		]);
	const ana = myStatusOf({ me, now: null, turns: line('a'), lineOrder: ['a', 'b'] }, T0);
	expect(ana).toEqual({ kind: 'next', place: 1, etaMin: 1, problem: 'failed' });
	const room = { started: true, toFix: 0 };
	const bar = pill({ now: null, me: ana, room, paused: false, connection: 'online', tv: 'ok' });
	expect(bar.line2).toEqual({ lead: '', status: t.nowbar.failedKept });
	const theo = myStatusOf({ me, now: null, turns: line('b'), lineOrder: ['a', 'b'] }, T0);
	expect(theo).toEqual({ kind: 'next', place: 2, etaMin: 4 });
	// Both yours: the one that plays is the one the bar reads.
	const both = new Map([
		['a', { ...turn({ mine: true, place: 1 }), status: 'picking' as const }],
		['b', { ...turn({ mine: true, place: 2, etaMin: 4 }), status: 'queued' as const }]
	]);
	expect(myStatusOf({ me, now: null, turns: both, lineOrder: ['a', 'b'] }, T0)).toEqual({
		kind: 'next',
		place: 2,
		etaMin: 4
	});
	// A picking turn further back is in line, as a failed one is.
	const back = new Map([
		['x', { ...turn({ place: 1 }), status: 'queued' as const }],
		['a', { ...turn({ mine: true, place: 2, etaMin: 4 }), status: 'picking' as const }]
	]);
	expect(myStatusOf({ me, now: null, turns: back, lineOrder: ['x', 'a'] }, T0)).toMatchObject({
		kind: 'in-line',
		place: 2
	});
});

test('myStatusOf: singing as lead or partner, with time left; out when every turn stepped out; else browsing', () => {
	const none = new Map<string, ReturnType<typeof turn>>();
	const lead = myStatusOf({ me, now: now({ singer: me }), turns: none, lineOrder: [] }, T0 + 10_000);
	expect(lead).toEqual({ kind: 'singing', leftSec: 160 });
	const partner = myStatusOf(
		{ me, now: now({ partner: me, state: 'paused' }), turns: none, lineOrder: [] },
		T0 + 99_000
	);
	// Paused: the clock holds.
	expect(partner).toEqual({ kind: 'singing', leftSec: 170 });
	// #3810: in the intro, before Start (D-37), it holds too, as the TV and /turn do.
	expect(myStatusOf({ me, now: now({ singer: me, state: 'intro' }), turns: none, lineOrder: [] }, T0 + 99_000)).toEqual(
		{ kind: 'singing', leftSec: 170 }
	);
	// A failed song on stage isn't yours to sing (D-11).
	expect(myStatusOf({ me, now: now({ singer: me, state: 'failed' }), turns: none, lineOrder: [] }, T0).kind).toBe(
		'browsing'
	);
	const out = new Map([['c', turn({ mine: true, out: true })]]);
	expect(myStatusOf({ me, now: now(), turns: out, lineOrder: [] }, T0).kind).toBe('out');
	expect(myStatusOf({ me: null, now: now(), turns: out, lineOrder: [] }, T0).kind).toBe('browsing');
});

test('G-18 §5: next with nobody on stage is not pink, and still reads "You\'re next"', () => {
	const base = { room: { started: true, toFix: 0 }, paused: false, connection: 'online', tv: 'ok' } as const;
	const p = pill({ ...base, now: null, me: { kind: 'next', place: 1 } });
	expect(p.tone).toBeNull();
	expect(p.line2.status).toBe(t.nowbar.nextSong(''));
});

test('NG-037: mySongOf names your turn at your place, else your first; out turns and others never', () => {
	const turns = new Map([
		['a', { mine: false, place: 1, songId: 'm-a' }],
		['b', { mine: true, out: true, place: 2, songId: 'm-b' }],
		['c', { mine: true, place: 3, songId: 'm-c' }],
		['d', { mine: true, place: 6, songId: 'm-d' }]
	]);
	const title = (id: string) => (id === 'm-x' ? undefined : `T-${id}`);
	const order = ['a', 'b', 'c', 'd'];
	expect(mySongOf(6, order, turns, title)).toBe('T-m-d');
	expect(mySongOf(undefined, order, turns, title)).toBe('T-m-c');
	expect(mySongOf(1, ['a'], turns, title)).toBe('');
	expect(mySongOf(1, ['x'], new Map([['x', { mine: true, place: 1, songId: 'm-x' }]]), title)).toBe('');
});

test('NG-037: afterMineOf remembers the song after yours for as long as it plays', () => {
	const none = { mine: '', after: '' };
	expect(afterMineOf(none, 't-other', false)).toEqual(none);
	const sang = afterMineOf(none, 't-me', true);
	expect(sang).toEqual({ mine: 't-me', after: '' });
	// Between songs nothing is on stage: kept.
	expect(afterMineOf(sang, null, false)).toBe(sang);
	const next = afterMineOf(sang, 't-next', false);
	expect(next).toEqual({ mine: 't-me', after: 't-next' });
	// The song after that is not "after yours".
	expect(afterMineOf(next, 't-later', false).after).not.toBe('t-later');
	expect(afterMineOf(next, 't-me2', true)).toEqual({ mine: 't-me2', after: '' });
});

test('nowViewOf resolves the singer, partner and song, and waits for rows that have not arrived', () => {
	const person = (id: string) => (id === 'missing' ? null : ({ id, firstName: id } as never));
	const song = (id: string) => ({ id, title: 'Mr Brightside' }) as never;
	const v = nowViewOf(now({ partner: { singerId: 's-mina' } }), { person, song })!;
	expect([v.singer.id, v.partner?.id, v.song.title, v.turnId]).toEqual(['s-theo', 's-mina', 'Mr Brightside', 't-on']);
	expect(nowViewOf(now({ partner: { singerId: 'missing' } }), { person, song })).toBeNull();
	expect(nowViewOf(null, { person, song })).toBeNull();
	// #2982: a room song ("Everyone's up", D-12) keeps its tag on stage; any other song has none.
	expect(nowViewOf(now({ forRoom: true }), { person, song })!.forRoom).toBe(true);
	expect('forRoom' in nowViewOf(now({}), { person, song })!).toBe(false);
});

test('toFixOf counts checks not ready or needing you; the bar’s playheadSec runs from positionAt and holds when paused', () => {
	const checks = ['ready', 'not-ready', 'needs-you', 'checking'].map((state) => ({ state })) as never;
	expect(toFixOf({ checks })).toBe(2);
	expect(toFixOf(null)).toBe(0);
	// #5083 ruling, one rule with H-03's toFix: a hard check still Checking counts, a soft one doesn't.
	expect(
		toFixOf({
			checks: [
				{ id: 'join', state: 'checking' },
				{ id: 'space', state: 'checking' }
			]
		} as never)
	).toBe(1);
	// Skipped for the room, or hidden on this phone: not counted (C-01 §7).
	const marked = [
		{ id: 'make', state: 'not-ready', hiddenForRoom: { by: { singerId: 's-a' }, at: '' } },
		{ id: 'space', state: 'not-ready' },
		{ id: 'test', state: 'not-ready' }
	] as never;
	expect(toFixOf({ checks: marked }, (id) => id === 'space')).toBe(1);
	expect(playheadSec(now(), T0 + 5_000)).toBe(35);
	expect(playheadSec(now({ state: 'paused' }), T0 + 5_000)).toBe(30);
	// With no TV reporting the clock runs on from positionAt, but never past the song's end (p19, #2007).
	expect(playheadSec(now({ durationSec: 32 }), T0 + 5_000)).toBe(32);
	expect(playheadSec(now({ durationSec: 0 }), T0 + 5_000)).toBe(35);
});

test('dotOf: someone else’s locks, else setup to fix with no other host; never while singing or once a lock lapsed', () => {
	const host = (over = {}) =>
		({ by: { singerId: 's-alex' }, since: '', locks: ['skip'], all: false, ...over }) as never;
	const base = { meId: 's-me', hostName: 'Alex', toFix: 0, started: true, singing: false, nowMs: T0 };
	expect(dotOf({ ...base, host: host() })).toEqual({ key: 'lock:s-alex:skip', reason: 'Alex locked 1 room control' });
	expect(dotOf({ ...base, host: host({ all: true }) })?.reason).toBe('Alex locked every room control');
	expect(dotOf({ ...base, host: host(), singing: true })).toBeNull();
	// Host away past opensAt: the locks no longer apply.
	expect(dotOf({ ...base, host: host({ away: { since: '', opensAt: '2026-12-04T20:00:00Z' } }) })).toBeNull();
	// Your own locks are no news.
	expect(dotOf({ ...base, host: host({ by: { singerId: 's-me' } }) })).toBeNull();
	expect(dotOf({ ...base, host: null, started: false, toFix: 2 })).toEqual({
		key: 'setup:2',
		reason: '2 setup checks to fix'
	});
	expect(dotOf({ ...base, host: null, started: true, toFix: 2 })).toBeNull();
});

test('C-DRW-01: the host opens at the song card; in the line, at the line; else the song', () => {
	expect(opensAt({ kind: 'in-line', place: 3 }, true)).toBe('song');
	expect(opensAt({ kind: 'in-line', place: 3 }, false)).toBe('line');
	expect(opensAt({ kind: 'next', place: 1 }, false)).toBe('line');
	expect(opensAt({ kind: 'browsing' }, false)).toBe('song');
});

test('G-18 §5 hint: after your first Add, on a browsing page, once per phone; again once 3 songs later if unopened', () => {
	const base = {
		me: { kind: 'in-line', place: 3 } as const,
		tone: null,
		tv: 'ok' as const,
		hasPick: true,
		path: '/',
		drawerOpen: false,
		seen: new Set<string>(),
		songs: 4,
		hintSongsAt: null
	};
	expect(hintOf(base)).toEqual({ kind: 'line', key: 'pill-hint' });
	expect(hintOf({ ...base, me: { kind: 'browsing' } })).toEqual({ kind: 'playing', key: 'pill-hint' });
	// Not before an Add, not off the browsing pages, not while singing, not with the drawer open.
	expect(hintOf({ ...base, hasPick: false })).toBeNull();
	expect(hintOf({ ...base, path: '/playlists' })).toBeNull();
	expect(hintOf({ ...base, me: { kind: 'singing', leftSec: 90 } })).toBeNull();
	expect(hintOf({ ...base, drawerOpen: true })).toBeNull();
	// Nor over a loud line 2 (R4A-06): it waits, unseen, and shows once the pill calms.
	expect(hintOf({ ...base, me: { kind: 'next', place: 1 }, tone: 'next' })).toBeNull();
	expect(hintOf({ ...base, tone: 'offline' })).toBeNull();
	// TV reconnecting is line 2 too, with no tone of its own: the hint waits, so the two never join.
	expect(hintOf({ ...base, me: { kind: 'next', place: 1 }, tv: 'reconnecting' })).toBeNull();
	expect(hintOf({ ...base, me: { kind: 'next', place: 1 } })).toEqual({ kind: 'line', key: 'pill-hint' });
	// Shown once (AT-17): then only the "again" one, 3 songs on and only while the drawer was never opened.
	const once = { ...base, seen: new Set(['pill-hint']), hintSongsAt: 4 };
	expect(hintOf(once)).toBeNull();
	expect(hintOf({ ...once, songs: 6 })).toBeNull();
	expect(hintOf({ ...once, songs: 7 })).toEqual({ kind: 'line', key: 'pill-hint-again' });
	expect(hintOf({ ...once, songs: 7, seen: new Set(['pill-hint', 'drawer-opened']) })).toBeNull();
	expect(hintOf({ ...once, songs: 9, seen: new Set(['pill-hint', 'pill-hint-again']) })).toBeNull();
	expect(['/', '/search', '/crates', '/browse/rock'].every(hintPage)).toBe(true);
});

test('D-26 beat ring tempo: one beat of the song, held to a range a ring can read; none without a tempo', () => {
	expect(beatMsOf(120)).toBe(500);
	expect(beatMsOf(90)).toBe(667);
	// Very fast: every other beat. Very slow: twice a beat.
	expect(beatMsOf(240)).toBe(500);
	expect(beatMsOf(40)).toBe(750);
	expect(beatMsOf(null)).toBeNull();
	expect(beatMsOf(0)).toBeNull();
	expect(beatMsOf(Number.NaN)).toBeNull();
});

test('tvOf: a TV that dropped still reads "reconnecting" once its seat frees (none), until it is back', () => {
	const seen = (statuses: ('ok' | 'reconnecting' | 'none')[]) => {
		let lost = false;
		return statuses.map((s) => {
			const r = tvOf(s, lost);
			lost = r.lost;
			return r.tv;
		});
	};
	// Dropped, past 5 s, past the seat's 15 s grace, then back.
	expect(seen(['ok', 'reconnecting', 'none', 'none', 'ok'])).toEqual([
		'ok',
		'reconnecting',
		'reconnecting',
		'reconnecting',
		'ok'
	]);
	// A room with no TV yet, and a TV freed with no drop first, say nothing of one.
	expect(seen(['none', 'ok', 'none'])).toEqual(['ok', 'ok', 'ok']);
});

test('#4513: TV sound is off reaches the host and the next singer, from the main screen only', () => {
	const off = [{ main: true, soundOff: true as const }, { main: false }];
	expect(soundOffFor(off, { isHost: true, next: false })).toBe(true);
	expect(soundOffFor(off, { isHost: false, next: true })).toBe(true);
	expect(soundOffFor(off, { isHost: false, next: false })).toBe(false);
	// A copy screen's blocked sound is not the room's.
	expect(soundOffFor([{ main: true }, { main: false, soundOff: true }], { isHost: true, next: true })).toBe(false);
});
