// #3835: an account delete or merge waits its PendingDeletes window (10 s + the 2 s grace, "so an Undo tapped as the
// toast closes still lands"), so its Undo token is good for that whole window, as the library delete's is.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { accountDeletes, accountMerges } from '$lib/server/people/admin';
import { createSigner } from '$lib/server/signed-token';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { DELETE as deleteAccount } from '$routes/api/admin/accounts/[personId]/+server';
import { POST as undoPost } from '$routes/api/admin/accounts/[personId]/undo/+server';
import { POST as mergePost } from '$routes/api/admin/accounts/[personId]/merge/+server';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-admin';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const clock = { now: T0 };

function installApp() {
	clock.now = T0;
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		hostKey: new HostKey(new KeySessions(db), KEY),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		publish: () => {},
		outbox: quietOutbox(),
		signer: createSigner(undefined, () => clock.now),
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const values = new Map([[ADMIN_COOKIE, app.hostKey.open(T0)]]);
	const host = {
		get: (n: string) => values.get(n),
		set: (n: string, v: string) => void values.set(n, v),
		delete: (n: string) => void values.delete(n)
	};
	return { app, host };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function event(cookies: unknown, params: Record<string, string>, body?: unknown) {
	const url = new URL('/x', ORIGIN);
	const request = new Request(url, {
		method: 'POST',
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({ request, url, cookies, params, route: { id: '/x' } }) as never;
}
const undoOf = async (res: Response) => ((await res.json()) as { data: { undo: string } }).data.undo;

test('an Undo of an account delete that lands in the grace (10-12 s), while the delete still waits, keeps the account', async () => {
	const { app, host } = installApp();
	const { person } = app.people.create('Theo', 1, T0);
	const undo = await undoOf(await deleteAccount(event(host, { personId: person.id })));
	clock.now = T0 + 11_000;
	expect(accountDeletes(app as never).windowMs).toBeGreaterThan(11_000);
	expect(accountDeletes(app as never).has(person.id)).toBe(true);
	expect((await undoPost(event(host, { personId: person.id }, { undo }))).status).toBe(200);
	await accountDeletes(app as never).flush();
	expect(app.people.exists(person.id)).toBe(true);
});

test('an Undo of an account merge that lands in the grace keeps both people', async () => {
	const { app, host } = installApp();
	const theo = app.people.create('Theo', 1, T0).person;
	const maya = app.people.create('Maya', 1, T0).person;
	const undo = await undoOf(await mergePost(event(host, { personId: theo.id }, { into: maya.id })));
	clock.now = T0 + 11_000;
	expect(accountMerges(app as never).has(theo.id)).toBe(true);
	expect((await undoPost(event(host, { personId: theo.id }, { undo }))).status).toBe(200);
	await accountMerges(app as never).flush();
	expect(app.people.exists(theo.id)).toBe(true);
});
