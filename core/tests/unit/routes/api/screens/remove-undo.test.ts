// Removing a screen waits out the Undo window (#1468): held, left off the list, undoable, then removed.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { screenRemovals } from '$lib/server/rooms/screen-removals';
import type { ScreensControl } from '$lib/server/rooms/tv-screens';
import type { ScreenRow as ScreenView } from '$lib/screens';
import { GET, POST } from '$routes/api/screens/+server';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

const view = (id: string, over: Partial<ScreenView> = {}): ScreenView => ({
	id,
	name: id,
	isTv: false,
	driftMs: null,
	isNew: false,
	canBeTv: true,
	canRemove: true,
	show: 'everything',
	...over
});

function installApp() {
	const db = migratedDb();
	let list = [view('tv', { isTv: true, canRemove: false }), view('kitchen')];
	const removed: string[] = [];
	const screens = {
		list: () => list,
		midSong: () => false,
		rename: (id: string) => list.some((s) => s.id === id),
		remove: (id: string) => {
			removed.push(id);
			list = list.filter((s) => s.id !== id);
			return 'ok' as const;
		},
		makeTv: (id: string) => {
			madeTv.push(id);
			return 'ok' as const;
		}
	} as unknown as ScreensControl;
	const madeTv: string[] = [];
	const app = {
		db,
		hostKey: new HostKey(db, 'correct-horse-battery-staple-screens'),
		singers: new SingerRepository(db),
		screens,
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const values = new Map([[ADMIN_COOKIE, app.hostKey.open(T0)]]);
	const cookies = { get: (n: string) => values.get(n), set: () => {}, delete: () => {} };
	return { app, screens, removed, madeTv, cookies };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const post = (cookies: unknown, body: unknown) =>
	POST({
		request: new Request('http://192.168.1.20:3000/api/screens', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		}),
		cookies
	} as never);
const names = async (cookies: unknown) =>
	((await (await GET({ cookies } as never)).json()) as { screens: ScreenView[] }).screens.map((s) => s.id);

test('a removed screen is held and off the list, Undo brings it back, and nothing was removed', async () => {
	const { cookies, removed } = installApp();
	const res = await post(cookies, { action: 'remove', id: 'kitchen' });
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, pending: true, undoMs: 10_000 });
	expect(await names(cookies)).toEqual(['tv']);
	expect((await post(cookies, { action: 'undo-remove', id: 'kitchen' })).status).toBe(200);
	expect(await names(cookies)).toEqual(['tv', 'kitchen']);
	expect(removed).toEqual([]);
});

test('once the window passes the screen is removed, and Undo is too late', async () => {
	const { cookies, removed, screens } = installApp();
	await post(cookies, { action: 'remove', id: 'kitchen' });
	await screenRemovals(screens).flush();
	expect(removed).toEqual(['kitchen']);
	expect((await post(cookies, { action: 'undo-remove', id: 'kitchen' })).status).toBe(409);
});

test("the room's TV and an unknown screen are refused at once", async () => {
	const { cookies, removed } = installApp();
	expect((await post(cookies, { action: 'remove', id: 'tv' })).status).toBe(409);
	expect((await post(cookies, { action: 'remove', id: 'nope' })).status).toBe(404);
	expect(removed).toEqual([]);
});

test('a joined guest may rename a screen but not make it the TV, remove it or undo; nobody unjoined may', async () => {
	const { app, removed, madeTv, cookies } = installApp();
	const token = app.singers.create('Ana', '#ff0000', T0, 'room-1').sessionToken;
	const guest = { get: (n: string) => (n === SESSION_COOKIE ? token : undefined), set: () => {}, delete: () => {} };
	const nobody = { get: () => undefined, set: () => {}, delete: () => {} };
	expect((await post(guest, { action: 'rename', id: 'kitchen', name: 'Den' })).status).toBe(200);
	// The TV's seat can end songs, so a guest seating their own tab would get around "Who can skip".
	expect((await post(guest, { action: 'tv', id: 'kitchen' })).status).toBe(403);
	expect((await post(guest, { action: 'remove', id: 'kitchen' })).status).toBe(403);
	expect((await post(guest, { action: 'undo-remove', id: 'kitchen' })).status).toBe(403);
	expect((await post(nobody, { action: 'rename', id: 'kitchen', name: 'Den' })).status).toBe(403);
	expect(removed).toEqual([]);
	expect(madeTv).toEqual([]);
	// The host still makes one the TV.
	expect((await post(cookies, { action: 'tv', id: 'kitchen' })).status).toBe(200);
	expect(madeTv).toEqual(['kitchen']);
});
