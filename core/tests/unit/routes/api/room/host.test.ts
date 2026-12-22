// D-02 contract tests: POST/DELETE /api/room/host and PUT /api/room/host/locks, through the real routes, the real
// RoomRepository and the real room gate. Acceptance of ENC-API-010 (#1909).
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { roomGate } from '$lib/server/rooms/room-gate';
import { POST as take, DELETE as stop } from '$routes/api/room/host/+server';
import { PUT as putLocks } from '$routes/api/room/host/locks/+server';
import type { RoomNotice } from '$lib/contract/socket';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const notices: RoomNotice[] = [];
	// One entry per roomChanged call: the deltas go once, with these notices.
	const changes: RoomNotice[][] = [];
	const app = {
		db,
		rooms,
		activeRoomId: rooms.create(T0).id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-host'),
		outbox: {
			...quietOutbox(),
			roomChanged: (...n: RoomNotice[]) => {
				changes.push(n);
				notices.push(...n);
			}
		},
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, notices, changes };
}
type App = ReturnType<typeof installApp>['app'];

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set: () => {}, delete: () => {} });

function joined(app: App, name: string, personId: string | null = null) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId, personId);
	return { id: s.id, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}

const req = (method: string, body?: unknown) =>
	new Request('http://192.168.1.20:3000/api/room/host', {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
const ev = (cookies: unknown, method: string, body?: unknown) =>
	routeEvent({ cookies, request: req(method, body) }) as never;
// D-40 requires `all`; these D-02 cases are about the single locks, so they send `all: false` unless they set it.
const locks = (cookies: unknown, body: unknown) =>
	putLocks(ev(cookies, 'PUT', body && typeof body === 'object' && 'locks' in body ? { all: false, ...body } : body));
const rawLocks = (cookies: unknown, body: unknown) => putLocks(ev(cookies, 'PUT', body));

test('two Take host at once: the first wins, the second gets 409 host_taken with detail.host', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	const [first, second] = await Promise.all([take(ev(maya.cookies, 'POST')), take(ev(ana.cookies, 'POST'))]);
	expect(first.status).toBe(200);
	expect(await first.json()).toEqual({
		ok: true,
		data: { host: { by: { singerId: maya.id }, since: new Date(T0).toISOString(), locks: [], all: false } }
	});
	expect(second.status).toBe(409);
	expect(await second.json()).toEqual({ ok: false, code: 'host_taken', retryable: false, detail: { host: maya.id } });
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
});

test('taking host locks nothing, and taking it again is a no-op with no second notice', async () => {
	const { app, notices } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	expect((await take(ev(maya.cookies, 'POST'))).status).toBe(200);
	expect(notices.map((n) => n?.key)).toEqual(['notice.host']);
	for (const control of [
		'playback',
		'skip',
		'line',
		'people',
		'screens',
		'settings',
		'crates',
		'phases',
		'night'
	] as const)
		expect(roomGate(app as never, ana.id, control)).toEqual({ ok: true });
	expect((await take(ev(maya.cookies, 'POST'))).status).toBe(200);
	expect(notices).toHaveLength(1);
});

test('Take host needs a joined phone: unjoined and an admin session alone are 401 not_joined (API-07)', async () => {
	const { app } = installApp();
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	for (const cookies of [jar({}), admin]) {
		const res = await take(ev(cookies, 'POST'));
		expect(res.status).toBe(401);
		expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	}
	expect(app.rooms.host(app.activeRoomId)).toBeNull();
});

test('locking `skip` makes a guest 403 locked on skip only; the host and other controls stay open', async () => {
	const { app, notices } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await take(ev(maya.cookies, 'POST'));
	const res = await locks(maya.cookies, { locks: ['skip'] });
	expect(res.status).toBe(200);
	expect(((await res.json()) as { data: { host: { locks: string[] } } }).data.host.locks).toEqual(['skip']);
	expect(notices.at(-1)).toMatchObject({ key: 'notice.lock', by: { singerId: maya.id }, what: 'skip' });
	expect(roomGate(app as never, ana.id, 'skip')).toMatchObject({ ok: false, code: 'locked' });
	expect(roomGate(app as never, ana.id, 'line')).toEqual({ ok: true });
	expect(roomGate(app as never, maya.id, 'skip')).toEqual({ ok: true });
	await locks(maya.cookies, { locks: [] });
	expect(roomGate(app as never, ana.id, 'skip')).toEqual({ ok: true });
});

test('one notice.lock per newly locked control, `what` naming it; opening one sends deltas and no notice', async () => {
	const { app, changes } = installApp();
	const maya = joined(app, 'Maya');
	await take(ev(maya.cookies, 'POST'));
	changes.length = 0;
	await locks(maya.cookies, { locks: ['line', 'skip'] });
	expect(changes).toHaveLength(1);
	expect(changes[0]!.map((n) => [n.key, n.what, n.by])).toEqual([
		['notice.lock', 'skip', { singerId: maya.id }],
		['notice.lock', 'line', { singerId: maya.id }]
	]);
	// Adding one more locks only that one; the two already locked are not told again.
	await locks(maya.cookies, { locks: ['line', 'skip', 'night'] });
	expect(changes[1]!.map((n) => n.what)).toEqual(['night']);
	// Opening controls: the room still hears the deltas, with no notice.
	await locks(maya.cookies, { locks: ['night'] });
	expect(changes[2]).toEqual([]);
	// Nothing changed: no deltas at all.
	await locks(maya.cookies, { locks: ['night'] });
	expect(changes).toHaveLength(3);
});

test('another phone of the host’s own kept person is not host and gets locked (DL-OWN-05)', async () => {
	const { app } = installApp();
	const { person } = app.people.create('Maya', 1, T0);
	const phone = joined(app, 'Maya', person.id);
	const tablet = joined(app, 'Maya (tablet)', person.id);
	await take(ev(phone.cookies, 'POST'));
	await locks(phone.cookies, { locks: ['skip'] });
	expect(roomGate(app as never, tablet.id, 'skip')).toMatchObject({ ok: false, code: 'locked' });
	expect((await locks(tablet.cookies, { locks: [] })).status).toBe(403);
	expect((await stop(ev(tablet.cookies, 'DELETE'))).status).toBe(403);
	expect(app.rooms.host(app.activeRoomId)?.locks).toEqual(['skip']);
});

test('locks are the host’s only, take only real controls, keep canonical order, and require `all` (D-40)', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	expect((await locks(maya.cookies, { locks: ['skip'] })).status).toBe(403);
	await take(ev(maya.cookies, 'POST'));
	expect((await locks(ana.cookies, { locks: ['skip'] })).status).toBe(403);
	expect((await locks(jar({}), { locks: ['skip'] })).status).toBe(401);
	for (const bad of [{}, { locks: 'skip' }, { locks: ['skip', 'nope'] }]) {
		const res = await locks(maya.cookies, bad);
		expect(res.status).toBe(400);
		expect(await res.json()).toMatchObject({ ok: false, code: 'bad_request' });
	}
	// A body without `all` is refused, so no client turns Lock everything on or off by omission.
	for (const bad of [{ locks: [] }, { locks: [], all: 'yes' }])
		expect((await rawLocks(maya.cookies, bad)).status).toBe(400);
	await locks(maya.cookies, { locks: ['night', 'skip', 'skip', 'playback'], all: false });
	expect(app.rooms.host(app.activeRoomId)?.locks).toEqual(['playback', 'skip', 'night']);
});

test('Stop being host is the host’s only; it opens every lock and tells the room', async () => {
	const { app, notices } = installApp();
	const maya = joined(app, 'Maya');
	const ana = joined(app, 'Ana');
	await take(ev(maya.cookies, 'POST'));
	await locks(maya.cookies, { locks: ['skip', 'line'] });
	expect((await stop(ev(ana.cookies, 'DELETE'))).status).toBe(403);
	const res = await stop(ev(maya.cookies, 'DELETE'));
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: {} });
	expect(app.rooms.host(app.activeRoomId)).toBeNull();
	expect(notices.at(-1)).toMatchObject({ key: 'notice.release', by: { singerId: maya.id } });
	expect(roomGate(app as never, ana.id, 'skip')).toEqual({ ok: true });
	// Free again: Ana may take it now.
	expect((await take(ev(ana.cookies, 'POST'))).status).toBe(200);
});
