// Removing a screen waits out the Undo window (#1468): held, left off the list, undoable, then removed.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, HOST_COOKIE } from '$lib/server/host-key';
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
		remove: (id: string) => {
			removed.push(id);
			list = list.filter((s) => s.id !== id);
			return 'ok' as const;
		}
	} as unknown as ScreensControl;
	const app = { db, hostKey: new HostKey(db, 'correct-horse-battery-staple-screens'), screens, now: () => T0 };
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const values = new Map([[HOST_COOKIE, app.hostKey.open(T0)]]);
	const cookies = { get: (n: string) => values.get(n), set: () => {}, delete: () => {} };
	return { screens, removed, cookies };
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

test('a guest can neither remove nor undo', async () => {
	installApp();
	const guest = { get: () => undefined, set: () => {}, delete: () => {} };
	expect((await post(guest, { action: 'remove', id: 'kitchen' })).status).toBe(403);
	expect((await post(guest, { action: 'undo-remove', id: 'kitchen' })).status).toBe(403);
});
