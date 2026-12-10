// The Screens page's actions on the real TV channel (D-28, D-41, D-47): what `app.screens` refuses for the room's TV,
// what it does to a copy, and how a screen too many is turned away at open.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TvShow } from '$lib/contract';
import type { Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-tv-screens-'));
process.env.DATA_DIR = dataDir;
const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { MAX_COOKIELESS_SCREENS } = await import('$lib/server/rooms/tv-screens');
afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

(await import('../own-app')).ownApp();
const app = getApp();
const SHUT_OUT_MS = 20;

/** A TV socket the channel can talk to; `closed` records a close it should never make. */
function screen(tvId?: string, show?: TvShow) {
	const closed: number[] = [];
	const ws = {
		data: { role: 'tv', roomId: app.activeRoomId, tvId, show },
		send: () => {},
		publish: () => {},
		close: (code: number) => void closed.push(code),
		ping: () => {},
		terminate: () => {},
		subscribe: () => {},
		isSubscribed: () => false
	} as unknown as Ws;
	return { ws, closed };
}

/** A fresh channel with the room's TV (the first cookie screen) and one copy, both open. A fresh room too: the seat
 *  and the room's TV are saved (#4136), so a channel over the last test's row would read as a restart. */
function room(shutOutAfterMs = SHUT_OUT_MS) {
	app.rooms.setTvSeat(app.activeRoomId, null);
	app.rooms.setRoomTv(app.activeRoomId, null);
	const tv = createTvChannel(app, { shutOutAfterMs });
	const main = screen('tv-main');
	const copy = screen('tv-copy');
	tv.open(main.ws);
	tv.open(copy.ws);
	return { tv, main, copy };
}

test("the room's TV can be neither removed nor set to words only; a copy can", () => {
	const { tv, copy } = room();
	expect(app.screens!.remove('tv-main')).toBe('is-tv');
	expect(app.screens!.setShow('tv-main', 'words')).toBe('is-tv');
	expect(app.screens!.setShow('tv-copy', 'words')).toBe('ok');
	expect(tv.screenState(copy.ws).role).toBe('words');
});

test('make this the TV is refused mid-song, and the screen that takes the seat shows the whole stage', () => {
	const { tv, copy } = room();
	app.screens!.setShow('tv-copy', 'words');
	const playing = app.state.playback.currentEntryId;
	app.state.setPlayback({ currentEntryId: 'e-on-stage' });
	try {
		expect(app.screens!.makeTv('tv-copy')).toBe('mid-song');
		expect(tv.seated(copy.ws)).toBe(false);
	} finally {
		app.state.setPlayback({ currentEntryId: playing });
	}
	expect(app.screens!.makeTv('tv-copy')).toBe('ok');
	expect(tv.seated(copy.ws)).toBe(true);
	expect(tv.screenState(copy.ws).role).toBe('main');
});

test('a ?show= layout seeds the screen it opens', () => {
	const tv = createTvChannel(app);
	const board = screen('tv-board', 'board');
	tv.open(board.ws);
	expect(tv.screenState(board.ws).role).toBe('board');
});

test('a removed screen is told after the Undo window, naming who, and its socket stays open; an Undo leaves it untouched', async () => {
	const { copy } = room();
	const by = { singerId: 'host-1' };
	expect(app.screens!.remove('tv-copy', by)).toBe('ok');
	expect(copy.ws.data.shutOut).toBeUndefined();
	await Bun.sleep(SHUT_OUT_MS * 3);
	expect(copy.ws.data.shutOut).toEqual({ status: 'removed', by });
	expect(copy.closed).toEqual([]);

	const again = room();
	app.screens!.remove('tv-copy', by);
	expect(app.screens!.restore('tv-copy')).toBe('ok');
	await Bun.sleep(SHUT_OUT_MS * 3);
	expect(again.copy.ws.data.shutOut).toBeUndefined();
});

test('#4875: restoreAll, the night close, lets every screen taken out tonight back in, a shut-out one on its socket', async () => {
	const { copy } = room();
	app.screens!.remove('tv-copy', { singerId: 'host-1' });
	await Bun.sleep(SHUT_OUT_MS * 3);
	expect(copy.ws.data.shutOut).toEqual({ status: 'removed', by: { singerId: 'host-1' } });
	expect(app.screens!.screens().find((s) => s.id === 'tv-copy')?.status).toBe('removed');
	app.screens!.restoreAll!();
	expect(copy.ws.data.shutOut).toBeUndefined();
	expect(app.screens!.screens().find((s) => s.id === 'tv-copy')?.status).not.toBe('removed');
	expect(app.screens!.restore('tv-copy')).toBe('not-removed');
	expect(copy.closed).toEqual([]);
});

test('#4535: remove, Undo, remove again: the second removal gets its whole window, not the first one', async () => {
	const window = 200;
	const { copy } = room(window);
	const by = { singerId: 'host-1' };
	app.screens!.remove('tv-copy', by);
	app.screens!.restore('tv-copy');
	await Bun.sleep(window * 0.6);
	app.screens!.remove('tv-copy', by);
	// Past the first removal's time, inside the second's.
	await Bun.sleep(window * 0.6);
	expect(copy.ws.data.shutOut).toBeUndefined();
	await Bun.sleep(window * 0.8);
	expect(copy.ws.data.shutOut).toEqual({ status: 'removed', by });
});

test('one cookieless screen too many is told too-many and refused, never closed; a screen with a cookie never is', () => {
	const tv = createTvChannel(app);
	for (let i = 0; i < MAX_COOKIELESS_SCREENS; i++) {
		const s = screen();
		expect(tv.refuseAtOpen(s.ws)).toBe(false);
		tv.open(s.ws);
	}
	const extra = screen();
	expect(tv.refuseAtOpen(extra.ws)).toBe(true);
	expect(extra.ws.data.shutOut).toEqual({ status: 'too-many' });
	expect(extra.ws.data.refused).toBe(true);
	expect(extra.closed).toEqual([]);
	expect(tv.refuseAtOpen(screen('tv-with-cookie').ws)).toBe(false);
});
