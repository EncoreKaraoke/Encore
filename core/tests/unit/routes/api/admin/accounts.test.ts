// The admin Accounts page (proposal 30 v2, PR 5b): host only, delete after an Undo window, merge in one transaction.
import { test, expect, afterEach } from 'bun:test';
import { eq } from 'drizzle-orm';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { accountDeletes } from '$lib/server/people/admin';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { RoomRepository } from '$lib/server/rooms/repository';
import { NightLog } from '$lib/server/nights/repository';
import { SavedSongs } from '$lib/server/songs/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import {
	nightOptOuts,
	people,
	performances,
	personDevices,
	personLogins,
	savedSongs,
	singers
} from '$lib/server/db/schema';
import { DELETE as deleteAccount } from '$routes/api/admin/accounts/[personId]/+server';
import { POST as undoDelete } from '$routes/api/admin/accounts/[personId]/undo/+server';
import { POST as mergePost } from '$routes/api/admin/accounts/[personId]/merge/+server';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-admin';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

function installApp() {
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
		savedSongs: new SavedSongs(db),
		hostKey: new HostKey(db, KEY),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		publish: () => {},
		releaseSinger: () => {},
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const host = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	return { app, room, host };
}
type App = ReturnType<typeof installApp>['app'];

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		get: (n: string) => values.get(n),
		set: (n: string, v: string) => void values.set(n, v),
		delete: (n: string) => void values.delete(n)
	};
}

function event(path: string, cookies: ReturnType<typeof jar>, params: Record<string, string> = {}, body?: unknown) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method: 'POST',
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return { request, url, cookies, params, route: { id: path } } as never;
}

/** A kept person with a phone, a night, a saved song and (optionally) a login. */
function person(app: App, name: string, song: string, login?: string) {
	const { person } = app.people.create(name, '#a796ff', T0);
	const s = app.singers.create(name, '#a796ff', T0, app.activeRoomId, person.id);
	app.db
		.insert(performances)
		.values({
			id: `p-${name}`,
			roomId: app.activeRoomId,
			nightId: 'n1',
			singerId: s.id,
			personId: person.id,
			mediaId: 'm1',
			entryId: `e-${name}`,
			startedAt: T0,
			endedAt: T0,
			end: 'finished'
		})
		.run();
	app.db
		.insert(savedSongs)
		.values({
			id: `s-${name}`,
			ownerKind: 'person',
			ownerId: person.id,
			source: 'local',
			sourceRef: song,
			title: song,
			savedAt: T0
		})
		.run();
	if (login) app.people.setLogin(person.id, login, '$argon2id$stub', T0);
	return person;
}

/** D-03 `POST /api/admin/accounts/{from}/merge { into }`. */
const merge = (cookies: ReturnType<typeof jar>, from: string, into: string) =>
	mergePost(event('/x', cookies, { personId: from }, { into }));

const guest = jar();
const fakeHost = jar({ [ADMIN_COOKIE]: 'not-a-host-session-token-at-all-0000000000' });

test('every route is admin only (D-03: 401 without a session)', async () => {
	const { app } = installApp();
	const theo = person(app, 'Theo', 'a');
	const maya = person(app, 'Maya', 'b');
	for (const cookies of [guest, fakeHost]) {
		expect((await deleteAccount(event('/x', cookies, { personId: theo.id }))).status).toBe(401);
		expect((await undoDelete(event('/x', cookies, { personId: theo.id }))).status).toBe(401);
		expect((await merge(cookies, theo.id, maya.id)).status).toBe(401);
	}
	expect(app.people.list()).toHaveLength(2);
	expect(accountDeletes(app as never).has(theo.id)).toBe(false);
});

test('a delete waits out the Undo window, then forgets the person and everything theirs', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	const res = await deleteAccount(event('/x', host, { personId: theo.id }));
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ pending: true, undoMs: 10_000 });
	// Still there inside the window.
	expect(app.people.exists(theo.id)).toBe(true);
	await accountDeletes(app as never).flush();
	expect(app.people.exists(theo.id)).toBe(false);
	expect(app.db.select().from(personDevices).all()).toEqual([]);
	expect(app.db.select().from(personLogins).all()).toEqual([]);
	expect(app.db.select().from(savedSongs).all()).toEqual([]);
	expect(app.db.select().from(performances).where(eq(performances.personId, theo.id)).all()).toEqual([]);
});

test('Undo inside the window keeps the account; after it, Undo is refused', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	await deleteAccount(event('/x', host, { personId: theo.id }));
	expect((await undoDelete(event('/x', host, { personId: theo.id }))).status).toBe(200);
	await accountDeletes(app as never).flush();
	expect(app.people.exists(theo.id)).toBe(true);
	const late = await undoDelete(event('/x', host, { personId: theo.id }));
	expect(late.status).toBe(410);
	expect(await late.json()).toEqual({ ok: false, code: 'undo_expired', retryable: false });
});

test('an unknown id is 404, and nothing else is touched', async () => {
	const { app, host } = installApp();
	person(app, 'Theo', 'a');
	expect((await deleteAccount(event('/x', host, { personId: 'nobody' }))).status).toBe(404);
	expect((await merge(host, 'nobody', 'else')).status).toBe(404);
	expect(app.people.list()).toHaveLength(1);
});

test('a merge moves phones, nights, history, saved songs and the login onto the person kept', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'shared', 'theo');
	const dup = person(app, 'Theo 2', 'shared');
	const own = { ownerKind: 'person', ownerId: dup.id, source: 'local', title: 'x', savedAt: T0 } as const;
	app.db
		.insert(savedSongs)
		.values({ id: 's-own', sourceRef: 'only-dup', ...own })
		.run();
	const res = await merge(host, dup.id, theo.id);
	expect(res.status).toBe(200);
	expect(app.people.exists(dup.id)).toBe(false);
	const devices = app.db.select().from(personDevices).all();
	const nights = app.db.select().from(singers).all();
	const history = app.db.select().from(performances).all();
	const saved = app.db.select().from(savedSongs).all();
	const logins = app.db.select().from(personLogins).all();
	expect(devices.map((d) => d.personId)).toEqual([theo.id, theo.id]);
	expect(new Set(nights.map((s) => s.personId))).toEqual(new Set([theo.id]));
	expect(history.map((p) => p.personId)).toEqual([theo.id, theo.id]);
	// A song both saved keeps one row; the duplicate's own song moves.
	expect(saved.map((s) => [s.ownerId, s.sourceRef]).sort()).toEqual([
		[theo.id, 'only-dup'],
		[theo.id, 'shared']
	]);
	expect(logins.map((l) => [l.personId, l.username])).toEqual([[theo.id, 'theo']]);
});

test("a merge into a person with no login takes the other's login", async () => {
	const { app, host } = installApp();
	const keep = person(app, 'Theo', 'a');
	const other = person(app, 'Theo 2', 'b', 'theo');
	await merge(host, other.id, keep.id);
	const logins = app.db.select().from(personLogins).all();
	expect(logins.map((l) => [l.personId, l.username])).toEqual([[keep.id, 'theo']]);
});

test("a merge keeps the stricter night choice: either one's opt-out ends up on the person kept", async () => {
	for (const optedOut of ['from', 'into', 'both', 'neither'] as const) {
		const { app, host } = installApp();
		const keep = person(app, 'Theo', 'a');
		const other = person(app, 'Theo 2', 'b');
		const ids = { from: [other.id], into: [keep.id], both: [other.id, keep.id], neither: [] }[optedOut];
		for (const subjectId of ids) app.db.insert(nightOptOuts).values({ subjectId, createdAt: T0 }).run();
		expect((await merge(host, other.id, keep.id)).status).toBe(200);
		const rows = app.db
			.select()
			.from(nightOptOuts)
			.all()
			.map((r) => r.subjectId);
		expect(rows).toEqual(optedOut === 'neither' ? [] : [keep.id]);
	}
});

test('a merge is refused for one person, or for one waiting to be deleted', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	const maya = person(app, 'Maya', 'b');
	expect((await merge(host, theo.id, theo.id)).status).toBe(400);
	expect((await mergePost(event('/x', host, { personId: theo.id }, {}))).status).toBe(400);
	await deleteAccount(event('/x', host, { personId: maya.id }));
	expect((await merge(host, theo.id, maya.id)).status).toBe(409);
	expect(app.people.list()).toHaveLength(2);
	accountDeletes(app as never).undo(maya.id);
});

test('a merge that fails partway changes nothing (one transaction)', async () => {
	const { app } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	const dup = person(app, 'Theo 2', 'b');
	// The merge's last step deletes the merged person; make it fail, after every row has moved.
	(app.db as unknown as { $client: { exec(sql: string): void } }).$client.exec(
		"CREATE TRIGGER no_delete BEFORE DELETE ON people BEGIN SELECT RAISE(ABORT, 'boom'); END;"
	);
	expect(() => app.people.merge(dup.id, theo.id)).toThrow();
	expect(app.db.select().from(personDevices).where(eq(personDevices.personId, dup.id)).all()).toHaveLength(1);
	expect(app.db.select().from(savedSongs).where(eq(savedSongs.ownerId, dup.id)).all()).toHaveLength(1);
	expect(app.db.select().from(people).all()).toHaveLength(2);
});
