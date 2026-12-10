// #4631: the People routes take only a singer joined in the active room, or the host. A session from an earlier room
// is no one here: before, `peopleActor` accepted it with that room's id.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { HostKey } from '$lib/server/host-key';
import { RoomRepository } from '$lib/server/rooms/repository';
import { peopleActor } from '$lib/server/singers/people-actor';
import { GET as listPeople } from '$routes/api/people/+server';
import { POST as remove } from '$routes/api/room/people/[singerId]/remove/+server';
import { POST as restore } from '$routes/api/room/people/[singerId]/restore/+server';
import type { EncoreApp } from '$lib/server/app';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const active = rooms.ensureActive(T0);
	const app = {
		db,
		activeRoomId: active.id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(db, 'correct-horse-battery-staple-admin'),
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const session = (roomId: string) => {
		const token = app.singers.create('Theo', 1, T0, roomId).sessionToken;
		return { get: (n: string) => (n === SESSION_COOKIE ? token : undefined) };
	};
	return { app, here: () => session(active.id), before: () => session(rooms.create(T0).id) };
}

const event = (cookies: { get: (n: string) => string | undefined }, body?: unknown) =>
	({
		cookies,
		params: { singerId: 'someone' },
		request: new Request('http://x/x', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body ?? {})
		})
	}) as never;

test('a session from another room is no actor, and every People route answers it 401 before doing anything', async () => {
	const { app, before } = installApp();
	const old = before();
	expect(peopleActor(app as unknown as EncoreApp, old)).toBeNull();
	expect((await listPeople(event(old))).status).toBe(401);
	for (const route of [remove, restore]) {
		const res = await route(event(old, { undo: 'x' }));
		expect(res.status).toBe(401);
		expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	}
});

test('CONTROL: a singer joined here is the actor, in the active room', () => {
	const { app, here } = installApp();
	const me = here();
	const id = app.singers.bySessionToken(me.get(SESSION_COOKIE))!.id;
	expect(peopleActor(app as unknown as EncoreApp, me)).toEqual({
		actor: { singerId: id, host: false },
		roomId: app.activeRoomId
	});
});
