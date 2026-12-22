// The admin Accounts page (proposal 30 v2, PR 5b): host only, delete after an Undo window, merge in one transaction.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { eq } from 'drizzle-orm';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { accountDeletes, accountMerges, settleMerges } from '$lib/server/people/admin';
import { createSigner } from '$lib/server/signed-token';
import { accountMerges as mergeRows, nights } from '$lib/server/db/schema';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import {
	nightOptOuts,
	participants,
	people,
	performances,
	personDevices,
	personLogins,
	playlists
} from '$lib/server/db/schema';
import { DELETE as deleteAccount } from '$routes/api/admin/accounts/[personId]/+server';
import { POST as undoDelete } from '$routes/api/admin/accounts/[personId]/undo/+server';
import { POST as mergePost } from '$routes/api/admin/accounts/[personId]/merge/+server';
import { GET as listAccounts } from '$routes/api/admin/accounts/+server';
import { GET as getAccount } from '$routes/api/admin/accounts/[personId]/+server';
import { PUT as setAdmin } from '$routes/api/admin/accounts/[personId]/admin/+server';
import { POST as signOutPhones } from '$routes/api/admin/accounts/[personId]/sign-out-phones/+server';
import { GET as sessionsCount } from '$routes/api/admin/sessions/count/+server';
import { DEVICE_COOKIE } from '$lib/server/people/repository';
import type { AccountDetail, AccountPage, AccountRow } from '$lib/contract';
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
		lyricsReports: new LyricsReports(db),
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
	return routeEvent({ request, url, cookies, params, route: { id: path } }) as never;
}

/** A kept person with a phone, a night, a saved song and (optionally) a login. */
function person(app: App, name: string, song: string, login?: string) {
	const { person } = app.people.create(name, 1, T0);
	const s = app.singers.create(name, 1, T0, app.activeRoomId, person.id);
	seedRows(app.db, { nights: ['n1'], room: app.activeRoomId });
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
		.insert(playlists)
		.values({ id: `p-${name}`, personId: person.id, name: song, createdAt: T0, updatedAt: T0 })
		.run();
	if (login) app.people.setLogin(person.id, login, '$argon2id$stub', T0);
	return person;
}

/** D-03 `POST /api/admin/accounts/{from}/merge { into }`. */
const merge = (cookies: ReturnType<typeof jar>, from: string, into: string) =>
	mergePost(event('/x', cookies, { personId: from }, { into }));

/** A merge that ran: posted, then its Undo window waited out (D-46). */
async function merged(app: App, cookies: ReturnType<typeof jar>, from: string, into: string) {
	const res = await merge(cookies, from, into);
	await accountMerges(app as never).flush();
	return res;
}

const mergeStatuses = (app: App) =>
	app.db
		.select()
		.from(mergeRows)
		.all()
		.map((r) => r.status);

const undoOf = async (res: Response) => ((await res.json()) as { data: { undo: string } }).data.undo;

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
	const body = (await res.json()) as { ok: true; data: { undo: string; undoMs: number } };
	expect([body.ok, typeof body.data.undo, body.data.undoMs]).toEqual([true, 'string', 10_000]);
	// Still there inside the window, but gone from Admin: its own acts 404 as its GET does (#5036).
	expect(app.people.exists(theo.id)).toBe(true);
	const acts = [
		signOutPhones(event('/x', host, { personId: theo.id })),
		setAdmin(event('/x', host, { personId: theo.id }, { on: false }))
	];
	for (const res of await Promise.all(acts)) expect(res.status).toBe(404);
	await accountDeletes(app as never).flush();
	expect(app.people.exists(theo.id)).toBe(false);
	expect(app.db.select().from(personDevices).all()).toEqual([]);
	expect(app.db.select().from(personLogins).all()).toEqual([]);
	expect(app.db.select().from(playlists).all()).toEqual([]);
	expect(app.db.select().from(performances).where(eq(performances.personId, theo.id)).all()).toEqual([]);
});

test('Undo inside the window keeps the account; after it, Undo is refused', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	const maya = person(app, 'Maya', 'b');
	const undo = await undoOf(await deleteAccount(event('/x', host, { personId: theo.id })));
	// D-46: the Undo takes the delete's signed token, for this person only.
	expect((await undoDelete(event('/x', host, { personId: theo.id }, {}))).status).toBe(400);
	expect((await undoDelete(event('/x', host, { personId: maya.id }, { undo }))).status).toBe(410);
	expect((await undoDelete(event('/x', host, { personId: theo.id }, { undo }))).status).toBe(200);
	// A token is good once: replayed after its Undo worked, even inside the window, it is 410.
	expect((await undoDelete(event('/x', host, { personId: theo.id }, { undo }))).status).toBe(410);
	await accountDeletes(app as never).flush();
	expect(app.people.exists(theo.id)).toBe(true);
	const again = await undoOf(await deleteAccount(event('/x', host, { personId: theo.id })));
	await accountDeletes(app as never).flush();
	const late = await undoDelete(event('/x', host, { personId: theo.id }, { undo: again }));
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

test('a merge moves phones, nights, history, playlists and the login onto the person kept', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'shared', 'theo');
	const dup = person(app, 'Theo 2', 'shared');
	const res = await merge(host, dup.id, theo.id);
	expect(res.status).toBe(200);
	const { undoMs, into } = ((await res.json()) as { data: { undoMs: number; into: string } }).data;
	expect([undoMs, into]).toEqual([10_000, theo.id]);
	// D-46: a pending operation; both people stay until its window is over, but the one merged away is off the list.
	expect(app.people.exists(dup.id)).toBe(true);
	const listed = await data<{ items: AccountRow[] }>(await listAccounts(event('/x', host)));
	expect(listed.items.map((r) => r.personId)).toEqual([theo.id]);
	expect((await getAccount(event('/x', host, { personId: dup.id }))).status).toBe(404);
	await accountMerges(app as never).flush();
	expect(app.people.exists(dup.id)).toBe(false);
	expect(mergeStatuses(app)).toEqual(['applied']);
	const devices = app.db.select().from(personDevices).all();
	const nights = app.db.select().from(participants).all();
	const history = app.db.select().from(performances).all();
	const lists = app.db.select().from(playlists).all();
	const logins = app.db.select().from(personLogins).all();
	expect(devices.map((d) => d.personId)).toEqual([theo.id, theo.id]);
	expect(new Set(nights.map((s) => s.personId))).toEqual(new Set([theo.id]));
	expect(history.map((p) => p.personId)).toEqual([theo.id, theo.id]);
	// Both playlists stay, even under one name (D-08 allows duplicate names), now the kept person's.
	expect(lists.map((l) => [l.id, l.personId]).sort()).toEqual([
		['p-Theo 2', theo.id],
		['p-Theo', theo.id]
	]);
	expect(logins.map((l) => [l.personId, l.username])).toEqual([[theo.id, 'theo']]);
});

test("a merge into a person with no login takes the other's login", async () => {
	const { app, host } = installApp();
	const keep = person(app, 'Theo', 'a');
	const other = person(app, 'Theo 2', 'b', 'theo');
	await merged(app, host, other.id, keep.id);
	const logins = app.db.select().from(personLogins).all();
	expect(logins.map((l) => [l.personId, l.username])).toEqual([[keep.id, 'theo']]);
});

test("a merge keeps the stricter night choice: either one's opt-out ends up on the person kept", async () => {
	for (const optedOut of ['from', 'into', 'both', 'neither'] as const) {
		const { app, host } = installApp();
		const keep = person(app, 'Theo', 'a');
		const other = person(app, 'Theo 2', 'b');
		const ids = { from: [other.id], into: [keep.id], both: [other.id, keep.id], neither: [] }[optedOut];
		for (const personId of ids) app.db.insert(nightOptOuts).values({ personId, createdAt: T0 }).run();
		expect((await merged(app, host, other.id, keep.id)).status).toBe(200);
		const rows = app.db
			.select()
			.from(nightOptOuts)
			.all()
			.map((r) => r.personId);
		expect(rows).toEqual(optedOut === 'neither' ? [] : [keep.id]);
	}
});

test('a merge is refused for one person (409 duplicate), or while either side has a delete or merge waiting', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	const maya = person(app, 'Maya', 'b');
	const ana = person(app, 'Ana', 'c');
	const same = await merge(host, theo.id, theo.id);
	expect([same.status, ((await same.json()) as { code: string }).code]).toEqual([409, 'duplicate']);
	expect((await mergePost(event('/x', host, { personId: theo.id }, {}))).status).toBe(400);
	await deleteAccount(event('/x', host, { personId: maya.id }));
	expect((await merge(host, theo.id, maya.id)).status).toBe(409);
	accountDeletes(app as never).undo(maya.id);
	// A pending merge holds both of its people: no second merge, no delete, until it ran or was undone.
	expect((await merge(host, theo.id, maya.id)).status).toBe(200);
	expect((await merge(host, ana.id, maya.id)).status).toBe(409);
	expect((await merge(host, theo.id, ana.id)).status).toBe(409);
	expect((await deleteAccount(event('/x', host, { personId: maya.id }))).status).toBe(409);
	expect(app.people.list()).toHaveLength(3);
});

test('D-46 a merge’s Undo inside the window keeps both people; after it, 410', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	const dup = person(app, 'Theo 2', 'b');
	const undo = await undoOf(await merge(host, dup.id, theo.id));
	expect((await undoDelete(event('/x', host, { personId: dup.id }, { undo }))).status).toBe(200);
	await accountMerges(app as never).flush();
	expect([app.people.exists(dup.id), app.people.exists(theo.id)]).toEqual([true, true]);
	expect(mergeStatuses(app)).toEqual(['undone']);
	const again = await undoOf(await merge(host, dup.id, theo.id));
	await accountMerges(app as never).flush();
	const late = await undoDelete(event('/x', host, { personId: dup.id }, { undo: again }));
	expect(late.status).toBe(410);
	expect(await late.json()).toEqual({ ok: false, code: 'undo_expired', retryable: false });
	expect(app.people.exists(dup.id)).toBe(false);
});

test('D-46 a merge a restart caught inside its window is applied at boot', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	const dup = person(app, 'Theo 2', 'b');
	await merge(host, dup.id, theo.id);
	// The timer died with the old process; the next boot reads the pending row.
	accountMerges(app as never).undo(dup.id);
	settleMerges(app);
	expect(app.people.exists(dup.id)).toBe(false);
	expect(mergeStatuses(app)).toEqual(['applied']);
});

test('#3826 a merge moves who ended the night: a turn End the night stopped, recorded after, names the survivor', async () => {
	const { app, room, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	const dup = person(app, 'Theo 2', 'b');
	seedRows(app.db, { participants: ['s-dup', 's-ana'], room: room.id });
	app.nights.close(room.id, T0 + 60_000, { singerId: 's-dup', personId: dup.id });
	// With the close's songless night gone, the stopped turn writes the night itself, from who ended it (`record`).
	app.db.delete(nights).where(eq(nights.roomId, room.id)).run();
	await merged(app, host, dup.id, theo.id);
	app.nights.record(
		{
			roomId: room.id,
			singerId: 's-ana',
			personId: null,
			mediaId: 'm1',
			entryId: 'e1',
			startedAt: T0,
			endedAt: T0 + 60_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null,
			partnerSingerId: null,
			partnerPersonId: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
	const [night] = app.db.select().from(nights).all();
	expect(night?.endedByPersonId).toBe(theo.id);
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
	expect(app.db.select().from(playlists).where(eq(playlists.personId, dup.id)).all()).toHaveLength(1);
	expect(app.db.select().from(people).all()).toHaveLength(2);
});

const data = async <T>(res: Response) => ((await res.json()) as { data: T }).data;

/** A phone kept by `personId`'s admin login: an admin session `via: 'login'`. */
function loginAdmin(app: App, personId: string) {
	app.people.setAdmin(personId, true, T0);
	return jar({ [DEVICE_COOKIE]: app.people.addDevice(personId, T0) });
}

const phonesOf = (app: App, personId: string) =>
	app.db.select().from(personDevices).where(eq(personDevices.personId, personId)).all().length;

test('#4529 a merge with an admin login on either side needs the key; a login admin gets 403 need key', async () => {
	const { app } = installApp();
	const ruth = person(app, 'Ruth', 'a', 'ruth');
	const guestP = person(app, 'Pat', 'b');
	const noLogin = person(app, 'Quinn', 'c');
	const asRuth = loginAdmin(app, ruth.id);
	for (const [from, into] of [
		[guestP.id, ruth.id],
		[ruth.id, noLogin.id]
	] as const) {
		const res = await merge(asRuth, from, into);
		expect(res.status).toBe(403);
		expect(await res.json()).toMatchObject({ code: 'forbidden', detail: { need: 'key' } });
	}
	expect(mergeStatuses(app)).toEqual([]);
	// With no admin login on either side, a login admin may still merge.
	expect((await merged(app, asRuth, guestP.id, noLogin.id)).status).toBe(200);
	expect(app.people.exists(guestP.id)).toBe(false);
});

test('#4529 merging a person into an admin login signs that person’s phones out first', async () => {
	const { app, host } = installApp();
	const ruth = person(app, 'Ruth', 'a', 'ruth');
	const pat = person(app, 'Pat', 'b');
	app.people.setAdmin(ruth.id, true, T0);
	expect((await merged(app, host, pat.id, ruth.id)).status).toBe(200);
	// Ruth's own phone stays; Pat's never becomes an admin phone.
	expect(phonesOf(app, ruth.id)).toBe(1);
	expect(app.people.loginOf(ruth.id)?.admin).toBe(true);
});

test('#4529 an admin login merged into a person with none signs out that person’s phones first', async () => {
	const { app, host } = installApp();
	const ruth = person(app, 'Ruth', 'a', 'ruth');
	const quinn = person(app, 'Quinn', 'b');
	app.people.addDevice(quinn.id, T0);
	app.people.setAdmin(ruth.id, true, T0);
	expect((await merged(app, host, ruth.id, quinn.id)).status).toBe(200);
	// The admin login moves to Quinn with Ruth's phone only; Quinn's two phones are signed out.
	expect(app.people.loginOf(quinn.id)?.admin).toBe(true);
	expect(phonesOf(app, quinn.id)).toBe(1);
});

test('#4529 a merge that makes nobody admin signs nobody out', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	const ruth = person(app, 'Ruth', 'b', 'ruth');
	app.people.setAdmin(ruth.id, true, T0);
	// Ruth's admin login goes with her; Theo's login wins and is not admin, so no phone gains admin.
	expect((await merged(app, host, ruth.id, theo.id)).status).toBe(200);
	expect(app.people.loginOf(theo.id)?.admin).toBe(false);
	expect(phonesOf(app, theo.id)).toBe(2);
});

test('D-46 GET /accounts: every kept person as an AccountRow, last seen newest first, 50 a page', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	clock.now = T0 + 1_000;
	const maya = person(app, 'Maya', 'b');
	app.people.touch(
		app.db.select().from(personDevices).where(eq(personDevices.personId, maya.id)).get()!.id,
		T0 + 5_000
	);
	const { items, next } = await data<{ items: AccountRow[]; next?: string }>(await listAccounts(event('/x', host)));
	expect(next).toBeUndefined();
	expect(items.map((r) => r.name)).toEqual(['Maya', 'Theo']);
	expect(items[1]).toEqual({
		personId: theo.id,
		name: 'Theo',
		slot: 1,
		phones: 1,
		hasPassword: true,
		nightsKept: 1,
		lastSeen: new Date(T0).toISOString(),
		admin: false,
		isHostNow: false
	});
	for (let i = 0; i < 50; i++) app.people.create(`P${i}`, 1, T0 - 1_000);
	const first = await data<AccountPage>(await listAccounts(event('/x', host)));
	// DL-BLD-305: `total` counts every kept person, on each page.
	expect([first.items.length, typeof first.next, first.total]).toEqual([50, 'string', 52]);
	const second = await data<AccountPage>(await listAccounts(event(`/x?cursor=${first.next}`, host)));
	expect([second.items.length, second.next, second.total]).toEqual([2, undefined, 52]);
	expect((await listAccounts(event('/x?cursor=nope', host))).status).toBe(400);
});

test('D-46 GET /accounts: tonight’s host is the person whose singer holds host; a pending delete is gone at once', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	const maya = person(app, 'Maya', 'b');
	app.rooms.takeHost(app.activeRoomId, app.singers.byPerson(theo.id)[0]!.id, T0);
	const list = async () =>
		(await data<{ items: AccountRow[] }>(await listAccounts(event('/x', host)))).items.map((r) => [
			r.name,
			r.isHostNow
		]);
	expect(await list()).toEqual([
		['Maya', false],
		['Theo', true]
	]);
	expect((await deleteAccount(event('/x', host, { personId: maya.id }))).status).toBe(200);
	expect(await list()).toEqual([['Theo', true]]);
	expect((await getAccount(event('/x', host, { personId: maya.id }))).status).toBe(404);
});

test('D-46 GET /accounts/{id}: AccountDetail with username, isMe and the last admin login; 404 for nobody', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	const maya = person(app, 'Maya', 'b');
	const asTheo = loginAdmin(app, theo.id);
	const d = await data<AccountDetail>(await getAccount(event('/x', asTheo, { personId: theo.id })));
	expect([d.username, d.isMe, d.admin, d.lastAdminLogin, d.phones]).toEqual(['theo', true, true, true, 2]);
	const m = await data<AccountDetail>(await getAccount(event('/x', host, { personId: maya.id })));
	expect([m.username, m.isMe, m.admin, m.lastAdminLogin, m.pending]).toEqual([undefined, false, false, false, false]);
	expect((await getAccount(event('/x', host, { personId: 'nobody' }))).status).toBe(404);
});

test('DL-BLD-309 GET /accounts/{id}: `pending` while a merge into it waits out its Undo window', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a');
	const maya = person(app, 'Maya', 'b');
	const merged = await mergePost(event('/x', host, { personId: maya.id }, { into: theo.id }));
	expect(merged.status).toBe(200);
	expect((await data<AccountDetail>(await getAccount(event('/x', host, { personId: theo.id })))).pending).toBe(true);
});

test('D-46 admin power: on needs the key (a login gets 403 forbidden, need key) and signs their phones out', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	const ruth = person(app, 'Ruth', 'b', 'ruth');
	const noLogin = person(app, 'Maya', 'c');
	const asRuth = loginAdmin(app, ruth.id);
	const put = (cookies: ReturnType<typeof jar>, personId: string, body: unknown) =>
		setAdmin(event('/x', cookies, { personId }, body));

	const login = await put(asRuth, theo.id, { on: true });
	expect(login.status).toBe(403);
	expect(await login.json()).toMatchObject({ code: 'forbidden', detail: { need: 'key' } });
	expect(await data(await put(host, theo.id, { on: true }))).toEqual({ admin: true, signedOutPhones: 1 });
	expect(app.people.devicesOf(theo.id)).toEqual([]);
	// Taking it away needs no key.
	expect(await data(await put(asRuth, theo.id, { on: false }))).toEqual({ admin: false, signedOutPhones: 0 });
	expect((await put(host, theo.id, {})).status).toBe(400);
	expect((await put(host, 'nobody', { on: true })).status).toBe(404);
	expect((await put(host, noLogin.id, { on: true })).status).toBe(409);
});

test('D-46 sign-out-phones answers how many; sessions/count is a count, the caller included', async () => {
	const { app, host } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	app.people.addDevice(theo.id, T0);
	expect(await data(await signOutPhones(event('/x', host, { personId: theo.id })))).toEqual({ signedOut: 2 });
	// #2547: the account stays, with no phones, its login and playlist kept; a second sign-out finds none.
	const d = await data<AccountDetail>(await getAccount(event('/x', host, { personId: theo.id })));
	expect([d.phones, d.username, d.nightsKept]).toEqual([0, 'theo', 1]);
	expect(app.db.select().from(playlists).where(eq(playlists.personId, theo.id)).all()).toHaveLength(1);
	expect(await data(await signOutPhones(event('/x', host, { personId: theo.id })))).toEqual({ signedOut: 0 });
	expect((await signOutPhones(event('/x', host, { personId: 'nobody' }))).status).toBe(404);

	expect(await data(await sessionsCount(event('/x', host)))).toEqual({ open: 1 });
	app.hostKey.open(T0);
	expect(await data(await sessionsCount(event('/x', host)))).toEqual({ open: 2 });
	// A login session has no row of its own: it counts itself.
	const ruth = person(app, 'Ruth', 'b', 'ruth');
	expect(await data(await sessionsCount(event('/x', loginAdmin(app, ruth.id))))).toEqual({ open: 3 });
});

test('D-46 every new accounts route is admin only', async () => {
	const { app } = installApp();
	const theo = person(app, 'Theo', 'a', 'theo');
	for (const cookies of [guest, fakeHost]) {
		expect((await listAccounts(event('/x', cookies))).status).toBe(401);
		expect((await getAccount(event('/x', cookies, { personId: theo.id }))).status).toBe(401);
		expect((await setAdmin(event('/x', cookies, { personId: theo.id }, { on: false }))).status).toBe(401);
		expect((await sessionsCount(event('/x', cookies))).status).toBe(401);
	}
});
