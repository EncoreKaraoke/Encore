import { expect, it } from 'bun:test';
import { read, socketSource } from '$test';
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

// The host-only surface and the socket side, pinned where they are wired.
it('server.ts turns a screen too many away at open and takes drift from copies only', () => {
	const src = socketSource();
	// server.ts's open turns the screen away before the room channel subscribes it.
	const open = read('server.ts').split('open(ws) {')[1]!.split('message(ws, raw)')[0]!;
	expect(open.indexOf('tv.refuseAtOpen(ws)')).toBeGreaterThan(-1);
	expect(open.indexOf('tv.refuseAtOpen(ws)')).toBeLessThan(open.indexOf('room.join(ws)'));
	expect(src.split('join(ws: Ws): void {')[1]!.split('present(ws')[0]).toContain('ws.subscribe(');
	expect(src.split('refuseAtOpen(ws: Ws): boolean {')[1]!.split('open(ws')[0]).toContain(
		'tvScreens.isFull(roomId, tvId)'
	);
	const drift = src.split("case 'tv:drift':")[1]!.split('break;')[0]!;
	expect(drift).toContain('!seated(ws)');
	expect(src).toContain('if (ws.data.refused) return;');
	// Remove refuses the main TV, and hands the seat of a screen standing in for it back first; the row stays, the
	// screen is told it was removed, and by whom, and its socket stays open (D-28, D-41, D-47, T-15).
	const remove = src.split('remove: (id, by) => {')[1]!.split("return 'ok';")[0]!;
	expect(remove).toContain("if (id === tvSeats.roomTv(room)) return 'is-tv';");
	expect(remove.indexOf('tvSeats.release(')).toBeLessThan(remove.indexOf('shutOut(ws,'));
	// The #2532 review: a stand-in keeps the seat through the Undo window, so an Undo leaves it holding it.
	expect(remove.indexOf('tvSeats.release(')).toBeGreaterThan(
		remove.indexOf('if (!tvScreens.isRemoved(room, id)) return;')
	);
	expect(remove.indexOf('if (!tvScreens.isRemoved(room, id)) return;')).toBeGreaterThan(remove.indexOf('setTimeout('));
	expect(remove).toContain('tvScreens.markRemoved(room, id, by);');
	expect(remove).not.toContain('.close(');
	expect(remove).not.toContain('forget(');
	// D-28, DL-BLD-32: one screen too many is told `too-many` in a snapshot, never closed with 4003.
	const refuse = src.split('refuseAtOpen(ws: Ws): boolean {')[1]!.split('open(ws')[0]!;
	expect(refuse).toContain("ws.data.shutOut = { status: 'too-many' };");
	expect(refuse).not.toContain('.close(');
	expect(src).not.toContain('TV_FULL_CLOSE_CODE');
	// The seat knows a song is on, and every broadcast that moves the current song is a boundary for it.
	expect(src).toContain('midSong: () => state.playback.currentEntryId !== null');
	const pub = src.split('function broadcast(e: ServerEvent | null): void {')[1]!.split('\n\t}')[0]!;
	expect(pub).toContain('tv.boundary();');
	expect(src.split('boundary(): void {')[1]!.split('\n\t\t}')[0]).toContain(
		'announceSeat(tvSeats.boundary(app.activeRoomId));'
	);
});

it('/api/room/screens is read by anyone joined, every change is the `screens` room control, and a mid-song "make this the TV" is refused', () => {
	expect(read('src/routes/api/room/screens/+server.ts')).toContain(
		"if (!joinedSingerId(cookies)) return apiFail(401, 'not_joined');"
	);
	// D-02, D-28: one gate first in every change, so rename, show, remove, restore, make-the-TV and reload are all lockable.
	expect(read('src/lib/server/rooms/screens-http.ts')).toContain("roomGate(app, singerId, 'screens')");
	for (const path of [
		'[id]/+server.ts',
		'[id]/restore/+server.ts',
		'[id]/resync/+server.ts',
		'[id]/make-tv/+server.ts',
		'[id]/reload/+server.ts',
		'invite/+server.ts'
	]) {
		const route = read(`src/routes/api/room/screens/${path}`);
		for (const handler of route.split(/export const (?:PATCH|DELETE|POST)/).slice(1))
			expect(handler.trimStart().split('\n')[1], path).toContain('const c = screensControl(cookies);');
	}
	const server = socketSource();
	expect(server.split('makeTv: (id) => {')[1]!.split('}')[0]).toContain(
		"if (app.screens!.midSong()) return 'mid-song';"
	);
});

// D-02, DL-BLD-65: naming the room's TV is the `screens` room control; a tap also asks `skip` and `whoCanSkip`, and
// otherwise takes nothing. Pinned at the two claim sites; no admin cookie is read.
it('the Screens page names the TV; a tap on a /tv takes the seat only when tapNamesTv allows it', () => {
	const server = socketSource();
	expect(server.split('makeTv: (id) => {')[1]!.split("return 'ok';")[0]).toContain(
		'tvSeats.claim(app.activeRoomId, key, true)'
	);
	const tap = server.split("case 'tv:claim':")[1]!.split('break;')[0]!;
	expect(tap).toContain('tapTakes(ws.data.roomId!)');
	expect(tap).toContain('announceSeat(tvSeats.claim(ws.data.roomId!, ws.data.tvKey, true));');
	// The one rule, read by the claim and by the old /tv's `tv:tap` alike.
	expect(server.split('function tapTakes(')[1]!.split('}')[0]).toContain(
		'tapNamesTv(hostNow(app, roomId), app.now(), whoCanSkip)'
	);
	// API-07: an admin session grants nothing in room controls, so the socket never reads one.
	expect(server.match(/hostByTokens\(|readAdminToken\(|hostToken/g)).toBeNull();
	expect(server.match(/tvSeats\.claim\(/g)?.length).toBe(2);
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

it('server.ts tells a screen its layout, keeps the TV on everything, and the API takes only a valid layout', () => {
	const server = socketSource();
	// A screen that takes the seat shows the whole stage, from every seat move (D-41's "keeps its own" waits for the
	// new TV: the old /tv draws a seat on Up next as the board alone).
	const seat = server.split('function announceSeat(')[1]!.split('\n\t}')[0]!;
	expect(seat).toContain('if (ws && n.mine) showEverythingOnSeat(ws.data.roomId!, n.key);');
	// The host cannot set the seat's screen to words only.
	const set = server.split('setShow: (id, show) => {')[1]!.split("return 'ok';")[0]!;
	expect(set).toContain("if (tvScreens.socketsOf(room, id).includes(tvSeats.holderKey(room) ?? -1)) return 'is-tv';");
	// The URL's layout is parsed, never passed through, and every connect is told its layout.
	expect(server).toContain("const show = role === 'tv' ? parseTvShow(url.searchParams.get('show')) : null;");
	const open = read('src/lib/server/ws/tv.ts').split('\t\topen(ws: Ws): void {')[1]!.split('heard(ws')[0]!;
	expect(open).toContain('tvScreens.connect(ws.data.roomId, ws.data.tvKey, ws.data.tvId, ws.data.show);');
	expect(open).toContain("type: 'tv:show'");
	// D-41's `shows` is matched against the contract's list, never passed through (screens.test.ts drives the 400).
	const route = read('src/routes/api/room/screens/[id]/+server.ts');
	expect(route).toContain('SCREEN_SHOWS.find((s) => s === body.shows)');
});
