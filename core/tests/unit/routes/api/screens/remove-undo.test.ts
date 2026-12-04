// Removing a screen waits out the Undo window (#1468): held, left off the list, undoable, then removed.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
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
	const rooms = new RoomRepository(db);
	const app = {
		db,
		hostKey: new HostKey(db, 'correct-horse-battery-staple-screens'),
		singers: new SingerRepository(db),
		rooms,
		activeRoomId: rooms.create(T0).id,
		screens,
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	// A phone joined to the room, which has no opt-in host: every screen action is theirs (D-02).
	const maya = joined(app, 'Maya');
	return { app, screens, removed, madeTv, cookies: maya.cookies, mayaId: maya.id };
}

function joined(app: { singers: SingerRepository; activeRoomId: string }, name: string) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	const cookies = {
		get: (n: string) => (n === SESSION_COOKIE ? s.sessionToken : undefined),
		set: () => {},
		delete: () => {}
	};
	return { id: s.id, cookies };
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

test('nobody unjoined may act on a screen, and an admin session alone is not joined (API-07)', async () => {
	const { app, removed } = installApp();
	const nobody = { get: () => undefined, set: () => {}, delete: () => {} };
	const res = await post(nobody, { action: 'rename', id: 'kitchen', name: 'Den' });
	expect(res.status).toBe(401);
	expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	const admin = {
		get: (n: string) => (n === ADMIN_COOKIE ? app.hostKey.open(T0) : undefined),
		set: () => {},
		delete: () => {}
	};
	expect((await post(admin, { action: 'remove', id: 'kitchen' })).status).toBe(401);
	expect(removed).toEqual([]);
});

test('with `screens` locked a guest is 403 locked on every action, and the host is not', async () => {
	const { app, removed, madeTv, cookies, mayaId } = installApp();
	app.rooms.takeHost(app.activeRoomId, mayaId, T0);
	app.rooms.setHostLocks(app.activeRoomId, ['screens']);
	const guest = joined(app, 'Ana').cookies;
	for (const body of [
		{ action: 'rename', id: 'kitchen', name: 'Den' },
		{ action: 'tv', id: 'kitchen' },
		{ action: 'remove', id: 'kitchen' },
		{ action: 'undo-remove', id: 'kitchen' },
		{ action: 'show', id: 'kitchen', show: 'words' }
	]) {
		const res = await post(guest, body);
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ ok: false, code: 'locked', retryable: false, detail: { host: mayaId } });
	}
	expect(removed).toEqual([]);
	expect(madeTv).toEqual([]);
	expect((await post(cookies, { action: 'tv', id: 'kitchen' })).status).toBe(200);
	expect(madeTv).toEqual(['kitchen']);
});
