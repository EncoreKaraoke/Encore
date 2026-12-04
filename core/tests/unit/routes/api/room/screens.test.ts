// ENC-API-070 (D-28): /api/room/screens/{id}… — every change the `screens` room control; a removal waits out the Undo
// window (#1468), held, left off the list, restorable, then removed naming who; reload reaches that screen.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { screenRemovals } from '$lib/server/rooms/screen-removals';
import type { ScreensControl } from '$lib/server/rooms/tv-screens';
import type { ScreenRow as ScreenView } from '$lib/screens';
import type { PersonRef } from '$lib/contract/roles';
import { GET } from '$routes/api/room/screens/+server';
import { DELETE, PATCH } from '$routes/api/room/screens/[id]/+server';
import { POST as restore } from '$routes/api/room/screens/[id]/restore/+server';
import { POST as makeTv } from '$routes/api/room/screens/[id]/make-tv/+server';
import { POST as reload } from '$routes/api/room/screens/[id]/reload/+server';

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
	const log: string[] = [];
	const removedBy: (PersonRef | undefined)[] = [];
	const screens: ScreensControl = {
		list: () => list,
		midSong: () => false,
		rename: (id, name) => (log.push(`rename ${id} ${name}`), list.some((s) => s.id === id)),
		remove: (id, by) => {
			log.push(`remove ${id}`);
			removedBy.push(by);
			list = list.filter((s) => s.id !== id);
			return 'ok';
		},
		reload: (id) => (log.push(`reload ${id}`), list.some((s) => s.id === id) ? 'sent' : 'unknown'),
		makeTv: (id) => (log.push(`tv ${id}`), 'ok'),
		setShow: (id, show) => (log.push(`show ${id} ${show}`), 'ok'),
		audio: () => null,
		chime: () => 'no-tv'
	};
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
	// A phone joined to the room, which has no opt-in host: every screen change is theirs (D-02).
	const maya = joined(app, 'Maya');
	return { app, screens, log, removedBy, cookies: maya.cookies, mayaId: maya.id };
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

type Handler = typeof PATCH;
const call = (handler: Handler, cookies: unknown, id: string, body?: unknown) =>
	handler({
		request: new Request(`http://192.168.1.20:3000/api/room/screens/${id}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body ?? {})
		}),
		cookies,
		params: { id }
	} as never) as Promise<Response>;
const names = async (cookies: unknown) =>
	((await (await GET({ cookies } as never)).json()) as { data: { screens: ScreenView[] } }).data.screens.map(
		(s) => s.id
	);

test('a removed screen is held and off the list, restore brings it back, and nothing was removed', async () => {
	const { cookies, log } = installApp();
	const res = await call(DELETE, cookies, 'kitchen');
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: { pending: true, undoMs: 10_000 } });
	expect(await names(cookies)).toEqual(['tv']);
	expect((await call(restore, cookies, 'kitchen')).status).toBe(200);
	expect(await names(cookies)).toEqual(['tv', 'kitchen']);
	expect(log).toEqual([]);
});

test('once the window passes the screen is removed naming who, and restore is too late (410)', async () => {
	const { cookies, log, removedBy, screens, mayaId } = installApp();
	await call(DELETE, cookies, 'kitchen');
	await screenRemovals(screens).flush();
	expect(log).toEqual(['remove kitchen']);
	expect(removedBy).toEqual([{ singerId: mayaId }]);
	const late = await call(restore, cookies, 'kitchen');
	expect(late.status).toBe(410);
	expect(await late.json()).toMatchObject({ ok: false, code: 'undo_expired' });
});

test("the room's TV and an unknown screen are refused at once", async () => {
	const { cookies, log } = installApp();
	const tv = await call(DELETE, cookies, 'tv');
	expect(tv.status).toBe(409);
	expect(await tv.json()).toMatchObject({ code: 'stale', detail: { reason: 'is-tv' } });
	expect((await call(DELETE, cookies, 'nope')).status).toBe(404);
	expect(log).toEqual([]);
});

test('PATCH renames and sets what a copy shows; the TV shows everything; a bad body is a 400', async () => {
	const { cookies, log } = installApp();
	const both = await call(PATCH, cookies, 'kitchen', { name: ' Den ', shows: 'words' });
	expect(await both.json()).toEqual({ ok: true, data: { name: 'Den', shows: 'words' } });
	expect((await call(PATCH, cookies, 'kitchen', { shows: 'all' })).status).toBe(200);
	expect(log).toEqual(['rename kitchen Den', 'show kitchen words', 'show kitchen everything']);
	expect((await call(PATCH, cookies, 'tv', { shows: 'board' })).status).toBe(409);
	for (const body of [{}, { name: '' }, { shows: 'lyrics' }])
		expect((await call(PATCH, cookies, 'kitchen', body)).status, JSON.stringify(body)).toBe(400);
	expect((await call(PATCH, cookies, 'nope', { name: 'Den' })).status).toBe(404);
	expect(log).toHaveLength(3);
});

test('reload reaches the screen named; one not open is 404', async () => {
	const { cookies, log } = installApp();
	expect((await call(reload, cookies, 'kitchen')).status).toBe(200);
	expect((await call(reload, cookies, 'gone')).status).toBe(404);
	expect(log).toEqual(['reload kitchen', 'reload gone']);
});

test('nobody unjoined may act on a screen, and an admin session alone is not joined (API-07)', async () => {
	const { app, log } = installApp();
	const nobody = { get: () => undefined, set: () => {}, delete: () => {} };
	const res = await call(PATCH, nobody, 'kitchen', { name: 'Den' });
	expect(res.status).toBe(401);
	expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	expect((await GET({ cookies: nobody } as never)).status).toBe(401);
	const admin = {
		get: (n: string) => (n === ADMIN_COOKIE ? app.hostKey.open(T0) : undefined),
		set: () => {},
		delete: () => {}
	};
	expect((await call(DELETE, admin, 'kitchen')).status).toBe(401);
	expect(log).toEqual([]);
});

test('acceptance: with `screens` locked, a guest rename returns locked, and so does every other change', async () => {
	const { app, log, cookies, mayaId } = installApp();
	app.rooms.takeHost(app.activeRoomId, mayaId, T0);
	app.rooms.setHostLocks(app.activeRoomId, ['screens']);
	const guest = joined(app, 'Ana').cookies;
	for (const [handler, body] of [
		[PATCH, { name: 'Den' }],
		[PATCH, { shows: 'words' }],
		[DELETE, undefined],
		[restore, undefined],
		[makeTv, undefined],
		[reload, undefined]
	] as [Handler, unknown][]) {
		const res = await call(handler, guest, 'kitchen', body);
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ ok: false, code: 'locked', retryable: false, detail: { host: mayaId } });
	}
	expect(log).toEqual([]);
	// Still readable, and the host is not locked out.
	expect(await names(guest)).toEqual(['tv', 'kitchen']);
	expect((await call(makeTv, cookies, 'kitchen')).status).toBe(200);
	expect(log).toEqual(['tv kitchen']);
});
