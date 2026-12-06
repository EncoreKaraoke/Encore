// ENC-SHELL-002 (01 §6.1, AR-31, AR-31a): where a finished moment's URL belongs. A room route needs a live room; the
// `/you/*` routes are yours and stay reachable after the night ends.
import { expect, test } from 'bun:test';
import { guardRoute, hasTurnIn, isRoomRoute, type RouteFacts } from '$lib/server/route-guard';

const joined: RouteFacts = { joined: true, hasTurn: false, ended: false };
const out: RouteFacts = { joined: false, hasTurn: false, ended: false };
const over: RouteFacts = { joined: true, hasTurn: false, ended: true };

test('AR-31a: the room routes, and the routes that are yours', () => {
	const room = [
		// G-05, the new phone's home, Discover at the root (#2007): Back after Leave must not show it (G-37-AT-03, QA-11).
		'/',
		'/search',
		'/browse/room',
		'/crates',
		'/crates/c1',
		'/song/m1',
		'/surprise',
		'/playlists',
		'/playlists/p1'
	];
	const more = ['/save/m1', '/line', '/now', '/turn', '/duet/m1', '/room', '/room/screens'];
	for (const p of [...room, ...more]) expect(isRoomRoute(p), p).toBe(true);
	for (const p of [
		'/you',
		'/you/name',
		'/you/nights/n1',
		'/you/help',
		'/ended',
		'/join',
		'/join/ABCDEF',
		'/removed',
		'/searching',
		// Discover moved to / (#2007): no route of its own any more.
		'/discover'
	])
		expect(isRoomRoute(p), p).toBe(false);
});

test('AR-31: /join while joined goes home; not joined, it renders', () => {
	expect(guardRoute('/join', joined)).toBe('/');
	expect(guardRoute('/join/ABCDEF', joined)).toBe('/');
	expect(guardRoute('/join', out)).toBeNull();
});

test('AR-31: /turn with no turn of yours goes home; with one it renders', () => {
	expect(guardRoute('/turn', joined)).toBe('/');
	expect(guardRoute('/turn', { ...joined, hasTurn: true })).toBeNull();
});

test('AR-31: a joined duet partner has the turn too; an invited one, a sung turn or nobody does not', () => {
	const duet = (state: 'invited' | 'joined', status = 'queued') => ({
		singerId: 'priya',
		partnerId: 'sam',
		duet: { state },
		status
	});
	expect(hasTurnIn([duet('joined')], 'priya')).toBe(true);
	expect(hasTurnIn([duet('joined')], 'sam')).toBe(true);
	expect(hasTurnIn([duet('joined', 'playing')], 'sam')).toBe(true);
	expect(hasTurnIn([duet('invited')], 'sam')).toBe(false);
	expect(hasTurnIn([duet('joined', 'done')], 'sam')).toBe(false);
	expect(hasTurnIn([duet('joined')], undefined)).toBe(false);
});

test('AR-31: a room route after you left goes to /join; after the night ended, to /ended', () => {
	for (const p of ['/', '/search', '/turn', '/room']) {
		expect(guardRoute(p, out), p).toBe('/join');
		expect(guardRoute(p, over), p).toBe('/ended');
	}
	// Yours, not the room's: still there after the night, and after you leave.
	for (const p of ['/you', '/you/nights/n1']) {
		expect(guardRoute(p, over), p).toBeNull();
		expect(guardRoute(p, out), p).toBeNull();
	}
});

test('AR-31: /removed while in the room goes home; /ended while the night is on goes home', () => {
	expect(guardRoute('/removed', joined)).toBe('/');
	expect(guardRoute('/removed', out)).toBeNull();
	expect(guardRoute('/ended', joined)).toBe('/');
	expect(guardRoute('/ended', over)).toBeNull();
});
