// #4631: the People routes take only a singer joined in the active room, or the host. A session from an earlier room
// is no one here: before, `peopleActor` accepted it with that room's id.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { peopleActor } from '$lib/server/singers/people-actor';
import { GET as listPeople } from '$routes/api/people/+server';
import { POST as remove } from '$routes/api/room/people/[singerId]/remove/+server';
import { POST as restore } from '$routes/api/room/people/[singerId]/restore/+server';
import type { EncoreApp } from '$lib/server/app';
import { routeEvent } from '../http/route-event';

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
		presence: new PresenceTracker(),
		settings: new SettingsRepository(db),
		state: { entries: [], playback: { currentEntryId: null } },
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

type Jar = { get: (n: string) => string | undefined };

/** The caller the hook would put on `locals` for these cookies. */
const callerFor = (cookies: Jar) => routeEvent({ cookies }).locals.caller;

const event = (cookies: Jar, body?: unknown) =>
	routeEvent({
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
	expect(peopleActor(app as unknown as EncoreApp, callerFor(old))).toBeNull();
	expect((await listPeople(event(old))).status).toBe(401);
	for (const route of [remove, restore]) {
		const res = await route(event(old, { undo: 'x' }));
		expect(res.status).toBe(401);
		expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	}
});

test('#5036: an admin session alone is not joined, so Remove and its Undo answer 401 whatever the id', async () => {
	const { app, here } = installApp();
	const known = app.singers.bySessionToken(here().get(SESSION_COOKIE))!.id;
	const key = app.hostKey.open(T0);
	const admin = { get: (n: string) => (n === ADMIN_COOKIE ? key : undefined) };
	for (const route of [remove, restore])
		for (const singerId of ['someone', known]) {
			const res = await route({ ...(event(admin, { undo: 'x' }) as object), params: { singerId } } as never);
			expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([401, 'not_joined']);
		}
});

test('#5036: removing yourself is 400 bad_request, a request that can never succeed (Leave is yours)', async () => {
	const { app, here } = installApp();
	const me = here();
	const id = app.singers.bySessionToken(me.get(SESSION_COOKIE))!.id;
	app.presence.connect(id, T0);
	const res = await remove({ ...(event(me) as object), params: { singerId: id } } as never);
	expect(res.status).toBe(400);
	expect(await res.json()).toEqual({ ok: false, code: 'bad_request', retryable: false });
	expect(app.singers.byId(id)).not.toBeNull();
});

test('CONTROL: a singer joined here is the actor, in the active room', () => {
	const { app, here } = installApp();
	const me = here();
	const id = app.singers.bySessionToken(me.get(SESSION_COOKIE))!.id;
	expect(peopleActor(app as unknown as EncoreApp, callerFor(me))).toEqual({
		actor: { singerId: id, host: false },
		roomId: app.activeRoomId
	});
});
