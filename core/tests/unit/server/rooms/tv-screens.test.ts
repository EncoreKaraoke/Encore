import { expect, it } from 'bun:test';
import {
	DRIFT_FRESH_MS,
	MAX_COOKIELESS_SCREENS,
	NEW_SCREEN_MS,
	RECONNECTING_MS,
	REMEMBER_MAX,
	REMEMBER_MS,
	TvScreens,
	cleanScreenName,
	screenNameTooLong,
	maxScreens,
	parseTvShow
} from '$lib/server/rooms/tv-screens';

const R = 'room';
const clock = () => {
	const c = { t: 1_000_000, now: () => c.t };
	return c;
};

// D-41: one `Screen` per card. Status from the sockets, removal kept across reconnects, sync from the drift.
it('D-41 rows: main first, then by joinedAt; ok, reconnecting for 30 s, then not-connected', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'tvA');
	c.t += 1_000;
	s.connect(R, 2, 'tvB');
	s.rename(R, 'tvB', 'Kitchen');
	expect(s.screens(R, 2, 'tvB').map((x) => [x.id, x.main, x.name, x.status])).toEqual([
		['tvB', true, 'Kitchen', 'ok'],
		['tvA', false, null, 'ok']
	]);
	expect(s.screens(R, 2, 'tvB')[1]!.joinedAt).toBe(new Date(1_000_000).toISOString());
	s.disconnect(R, 1);
	c.t += RECONNECTING_MS - 1;
	expect(s.screens(R, null, null).find((x) => x.id === 'tvA')!.status).toBe('reconnecting');
	c.t += 1;
	expect(s.screens(R, null, null).find((x) => x.id === 'tvA')!.status).toBe('not-connected');
	s.connect(R, 3, 'tvA');
	expect(s.screens(R, null, null).find((x) => x.id === 'tvA')!.status).toBe('ok');
});

it('D-41 rows: a removed screen names who, stays removed across a reconnect, and restore lets it back', () => {
	const s = new TvScreens(clock().now);
	s.connect(R, 1, 'tvA');
	s.markRemoved(R, 'tvA', { singerId: 'maya' });
	const removed = () => s.screens(R, null, null)[0]!;
	expect(removed()).toMatchObject({ status: 'removed', removedBy: { singerId: 'maya' } });
	s.disconnect(R, 1);
	s.connect(R, 2, 'tvA');
	expect(removed().status).toBe('removed');
	expect(s.restore(R, 'tvA')).toBe(true);
	expect(removed()).not.toHaveProperty('removedBy');
	expect(removed().status).toBe('ok');
	expect(s.restore(R, 'tvA')).toBe(false);
});

it('D-41 rows: behind past 300 ms with behindSec to a tenth; syncing during a resync; the main TV is always ok', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'tvA');
	s.connect(R, 2, 'tvB');
	const b = () => s.screens(R, 1, 'tvA').find((x) => x.id === 'tvB')!;
	s.drift(R, 2, 300);
	expect(b()).toMatchObject({ sync: 'ok' });
	expect(b()).not.toHaveProperty('behindSec');
	s.drift(R, 2, -1_260);
	expect(b()).toMatchObject({ sync: 'behind', behindSec: 1.3 });
	s.startSync(R, 'tvB', c.t + 2_000);
	expect(b().sync).toBe('syncing');
	c.t += 2_000;
	expect(b().sync).toBe('behind');
	s.drift(R, 1, 5_000);
	expect(s.screens(R, 1, 'tvA')[0]).toMatchObject({ id: 'tvA', main: true, sync: 'ok' });
});

it('numbers screens in the order they first open, and lists the TV first', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'tvA');
	s.connect(R, 2, 'tvB');
	s.connect(R, 3, undefined);
	expect(s.list(R, 2, 'tvB').map((v) => [v.name, v.isTv, v.canBeTv, v.canRemove])).toEqual([
		['Screen 2', true, true, false],
		['Screen 1', false, true, true],
		['Screen 3', false, false, true]
	]);
	// A screen standing in for the room's TV holds the seat and can still be removed.
	expect(s.list(R, 1, 'tvB').map((v) => [v.name, v.isTv, v.canRemove])).toEqual([
		['Screen 1', true, true],
		['Screen 2', false, false],
		['Screen 3', false, true]
	]);
});

it('a screen with two tabs is one row, and a reload keeps its number and name', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'tvA');
	s.connect(R, 2, 'tvA');
	expect(s.list(R, null, null)).toHaveLength(1);
	expect(s.rename(R, 'tvA', 'Kitchen')).toBe(true);
	s.disconnect(R, 1);
	s.disconnect(R, 2);
	s.connect(R, 3, 'tvA');
	expect(s.list(R, null, null)[0]).toMatchObject({ id: 'tvA', name: 'Kitchen', isNew: false });
});

it("a reload's old page, replaced under a new cookie, is not listed as a copy (#1786)", () => {
	const s = new TvScreens(clock().now);
	s.connect(R, 1, 'tvA');
	s.connect(R, 2, 'tvA2');
	expect(s.list(R, 2, 'tvA2', [1]).map((v) => [v.id, v.isTv])).toEqual([['tvA2', true]]);
});

it('a removed screen forgets its name and comes back as a new one', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'tvA');
	s.rename(R, 'tvA', 'Kitchen');
	s.forget(R, 'tvA');
	s.disconnect(R, 1);
	s.connect(R, 2, 'tvA');
	expect(s.list(R, null, null)[0]).toMatchObject({ name: 'Screen 1', isNew: true });
});

it('only an open screen can be renamed', () => {
	const s = new TvScreens(clock().now);
	expect(s.rename(R, 'nobody', 'Kitchen')).toBe(false);
});

it('a new screen is the arrival for a minute, until it is named', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'tvA');
	s.connect(R, 2, 'tvB');
	expect(s.list(R, 1, 'tv').map((v) => v.isNew)).toEqual([false, true]);
	s.rename(R, 'tvB', 'Hall');
	expect(s.list(R, 1, 'tv')[1]!.isNew).toBe(false);
	s.connect(R, 3, 'tvC');
	c.t += NEW_SCREEN_MS;
	expect(s.list(R, 1, 'tv')[2]!.isNew).toBe(false);
});

it('drift is a copy-only, finite, fresh report', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'tv');
	s.connect(R, 2, 'copy');
	s.drift(R, 1, 30);
	s.drift(R, 2, -12.4);
	expect(s.list(R, 1, 'tv').map((v) => v.driftMs)).toEqual([null, -12]);
	for (const bad of [Number.NaN, Infinity, '5', null]) s.drift(R, 2, bad);
	expect(s.list(R, 1, 'tv')[1]!.driftMs).toBe(-12);
	s.drift(R, 2, 1e9);
	expect(s.list(R, 1, 'tv')[1]!.driftMs).toBe(60_000);
	c.t += DRIFT_FRESH_MS;
	expect(s.list(R, 1, 'tv')[1]!.driftMs).toBeNull();
});

// The review of #1204: a script minting cookies filled a cookied cap, and the room's own TV was refused. A cookie is
// free to mint, so only cookieless sockets, which can never hold the seat, are capped.
it('only cookieless sockets are capped; a screen with a cookie is never turned away', () => {
	const s = new TvScreens(clock().now);
	expect(s.isFull(R, undefined)).toBe(false);
	for (let i = 0; i < MAX_COOKIELESS_SCREENS; i++) s.connect(R, i + 1, undefined);
	expect(s.isFull(R, undefined)).toBe(true);
	for (let i = 0; i < 100; i++) s.connect(R, 100 + i, `minted${i}`);
	expect(s.isFull(R, 'theTv')).toBe(false);
	expect(s.isFull('another room', undefined)).toBe(false);
	s.disconnect(R, 1);
	expect(s.isFull(R, undefined)).toBe(false);
});

// D-47 (#2473 review): the cap is ENCORE_MAX_SCREENS, the same number the screen is told (`limit`); 0 is no cap.
it('the cap is ENCORE_MAX_SCREENS: 8 lets eight cookieless screens in, 0 never refuses one', () => {
	const eight = new TvScreens(clock().now, maxScreens('8'));
	expect(eight.limit).toBe(8);
	for (let i = 0; i < 7; i++) eight.connect(R, i + 1, undefined);
	expect(eight.isFull(R, undefined)).toBe(false);
	eight.connect(R, 8, undefined);
	expect(eight.isFull(R, undefined)).toBe(true);

	const open = new TvScreens(clock().now, maxScreens('0'));
	expect(open.limit).toBe(0);
	for (let i = 0; i < 50; i++) open.connect(R, i + 1, undefined);
	expect(open.isFull(R, undefined)).toBe(false);

	// Unset is the default, 4.
	expect(new TvScreens(clock().now, maxScreens(undefined)).limit).toBe(MAX_COOKIELESS_SCREENS);
});

it('closed screens are remembered for a day and at most REMEMBER_MAX of them; numbers stay small', () => {
	const c = clock();
	const s = new TvScreens(c.now);
	s.connect(R, 1, 'kitchen');
	s.rename(R, 'kitchen', 'Kitchen');
	s.disconnect(R, 1);
	// Cookies minted by a script: each is closed at once, and none grows the numbers past the cap.
	for (let i = 0; i < REMEMBER_MAX + 50; i++) {
		s.connect(R, 10 + i, `minted${i}`);
		s.disconnect(R, 10 + i);
	}
	s.connect(R, 9999, 'fresh');
	const n = Number(s.list(R, null, null)[0]!.name.replace('Screen ', ''));
	expect(n).toBeLessThanOrEqual(REMEMBER_MAX + 1);
	s.disconnect(R, 9999);
	// The oldest, Kitchen, was the first to go.
	s.connect(R, 2, 'kitchen');
	expect(s.list(R, null, null)[0]!.name).not.toBe('Kitchen');
	s.disconnect(R, 2);
	// A name within the day survives; past it, it is gone.
	const t = new TvScreens(c.now);
	t.connect(R, 1, 'hall');
	t.rename(R, 'hall', 'Hall');
	t.disconnect(R, 1);
	c.t += REMEMBER_MS - 1;
	t.connect(R, 2, 'hall');
	expect(t.list(R, null, null)[0]!.name).toBe('Hall');
	t.disconnect(R, 2);
	c.t += REMEMBER_MS + 1;
	t.connect(R, 3, 'other');
	t.connect(R, 4, 'hall');
	expect(t.list(R, null, null).map((v) => v.name)).toEqual(['Screen 1', 'Screen 2']);
});

it('cleanScreenName trims, folds space, drops control characters, NFC-normalises and caps the length (D-41)', () => {
	expect(cleanScreenName('  Living \n room  TV ')).toBe('Living room TV');
	expect(cleanScreenName('a\u0000b\u007f')).toBe('ab');
	expect(cleanScreenName('x'.repeat(40))).toHaveLength(24);
	expect(cleanScreenName('x'.repeat(23) + '\u{1F4FA}')).toBe('x'.repeat(23));
	expect(cleanScreenName('Café')).toBe('Café');
	expect(screenNameTooLong('x'.repeat(24))).toBe(false);
	expect(screenNameTooLong(`  ${'x'.repeat(24)}  `)).toBe(false);
	expect(screenNameTooLong('x'.repeat(25))).toBe(true);
	for (const bad of ['', '   ', '\u0001', 42, null, undefined]) expect(cleanScreenName(bad)).toBeNull();
});

// Proposal 34, PR 4: Words only.
it('a screen shows everything until set; a ?show= seeds only a screen with no layout yet', () => {
	const s = new TvScreens(clock().now);
	s.connect(R, 1, 'tvA');
	expect(s.show(R, 'tvA')).toBe('all');
	s.connect(R, 2, 'tvB', 'words');
	expect(s.show(R, 'tvB')).toBe('words');
	// The host's later choice outlives a reload of the bookmarked URL.
	expect(s.setShow(R, 'tvB', 'all')).toBe(true);
	s.disconnect(R, 2);
	s.connect(R, 3, 'tvB', 'words');
	expect(s.show(R, 'tvB')).toBe('all');
	expect(s.list(R, 1, 'tvA').map((v) => [v.id, v.show])).toEqual([
		['tvA', 'all'],
		['tvB', 'all']
	]);
});

it('only an open screen takes a layout, and a removed screen forgets it', () => {
	const s = new TvScreens(clock().now);
	expect(s.setShow(R, 'nobody', 'words')).toBe(false);
	s.connect(R, 1, 'tvA');
	s.setShow(R, 'tvA', 'words');
	s.forget(R, 'tvA');
	expect(s.show(R, 'tvA')).toBe('all');
	expect(s.screenOf(R, 1)).toBe('tvA');
	expect(s.screenOf(R, 99)).toBeUndefined();
});

it('parseTvShow takes the three layouts and nothing else', () => {
	expect(parseTvShow('all')).toBe('all');
	expect(parseTvShow('words')).toBe('words');
	expect(parseTvShow('board')).toBe('board');
	for (const bad of ['lyrics', 'Words', 'BOARD', '', null, undefined, 1, {}]) expect(parseTvShow(bad)).toBeNull();
});

// #4513: phones hear the main screen's `tv:audio` as `soundOff`; a copy's blocked sound, or a TV gone, says nothing.
it('soundOff: only the connected main screen whose sound is blocked', () => {
	const s = new TvScreens(clock().now);
	s.connect(R, 1, 'tvA');
	s.connect(R, 2, 'tvB');
	const off = () => s.screens(R, 1, 'tvA').map((x) => [x.id, x.soundOff ?? false]);
	s.setAudioBlocked(R, 'tvB', true);
	expect(off()).toEqual([
		['tvA', false],
		['tvB', false]
	]);
	s.setAudioBlocked(R, 'tvA', true);
	expect(off()).toEqual([
		['tvA', true],
		['tvB', false]
	]);
	s.disconnect(R, 1);
	expect(s.screens(R, null, 'tvA')[0]).not.toHaveProperty('soundOff');
	s.connect(R, 3, 'tvA');
	s.setAudioBlocked(R, 'tvA', false);
	expect(s.screens(R, 3, 'tvA')[0]).not.toHaveProperty('soundOff');
});
