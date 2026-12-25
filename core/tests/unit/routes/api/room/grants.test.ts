// #6222 per-person grants: PUT /api/room/people/{id}/grants through the real route, the real RoomRepository and the
// real room gate. Who may write them (the host's session only), what they open (skip and sound, for the person they
// name, through a lock), what a copied cookie gets, and when they end.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { roomGate } from '$lib/server/rooms/room-gate';
import { inviteViews } from '$lib/server/rooms/handover';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { POST as take, DELETE as stop } from '$routes/api/room/host/+server';
import { PUT as putLocks } from '$routes/api/room/host/locks/+server';
import { POST as handover } from '$routes/api/room/host/handover/+server';
import { POST as accept } from '$routes/api/room/host/handover/[id]/accept/+server';
import { PUT as putGrants } from '$routes/api/room/people/[singerId]/grants/+server';
import type { PlaybackState } from '$lib/contract';
import type { RoomNotice } from '$lib/contract/socket';
import { routeEvent } from '../../../server/http/route-event';
import { factsFor, nothingSung, WARMUP } from '../../../server/realtime/room-facts';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const changes: RoomNotice[][] = [];
	const app = {
		db,
		rooms,
		activeRoomId: rooms.create(T0).id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-host'),
		publish: () => {},
		outbox: { ...quietOutbox(), roomChanged: (...n: RoomNotice[]) => void changes.push(n) },
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, changes };
}
type App = ReturnType<typeof installApp>['app'];
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

type Jar = { get: (n: string) => string | undefined; set: () => void; delete: () => void };
const jar = (values: Record<string, string>): Jar => ({ get: (n) => values[n], set: () => {}, delete: () => {} });
function joined(app: App, name: string) {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	app.presence.connect(s.id, T0);
	return { id: s.id, token: s.sessionToken, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}
const req = (method: string, body?: unknown) =>
	new Request('http://192.168.1.20:3000/api/room/people/x/grants', {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
const ev = (cookies: Jar, method: string, body?: unknown, params: Record<string, string> = {}) =>
	routeEvent({ cookies, request: req(method, body), params }) as never;
const grant = (cookies: Jar, singerId: string, body: unknown) => putGrants(ev(cookies, 'PUT', body, { singerId }));
const json = async (r: Response) => (await r.json()) as { ok: boolean; code?: string; data?: any };

/** Maya hosts with Skip and Key and guide locked; Sam and Priya are guests. */
async function lockedRoom() {
	const { app, changes } = installApp();
	const maya = joined(app, 'Maya');
	const sam = joined(app, 'Sam');
	const priya = joined(app, 'Priya');
	expect((await take(ev(maya.cookies, 'POST'))).status).toBe(200);
	expect((await putLocks(ev(maya.cookies, 'PUT', { locks: ['skip', 'sound'], all: false }))).status).toBe(200);
	changes.length = 0;
	return { app, changes, maya, sam, priya };
}
const gate = (app: App, id: string, c: 'skip' | 'sound' | 'people') => roomGate(app as never, id, c).ok;

test('the host lets Sam skip through the lock; Priya is still refused, and Sam gets nothing else', async () => {
	const { app, changes, maya, sam, priya } = await lockedRoom();
	expect(gate(app, sam.id, 'skip')).toBe(false);
	const res = await grant(maya.cookies, sam.id, { controls: ['skip'] });
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: { controls: ['skip'] } });
	expect(gate(app, sam.id, 'skip')).toBe(true);
	expect(gate(app, sam.id, 'sound')).toBe(false);
	expect(gate(app, priya.id, 'skip')).toBe(false);
	// One broadcast, with no notice: the room is told nothing.
	expect(changes).toEqual([[]]);
	// Under Lock everything a grant still opens only its own control.
	await putLocks(ev(maya.cookies, 'PUT', { locks: ['skip', 'sound'], all: true }));
	expect(gate(app, sam.id, 'skip')).toBe(true);
	expect(gate(app, sam.id, 'people')).toBe(false);
});

test('the PUT is the whole set and idempotent; an empty set clears it; order is the contract order', async () => {
	const { app, maya, sam } = await lockedRoom();
	for (let i = 0; i < 2; i++)
		expect(await json(await grant(maya.cookies, sam.id, { controls: ['sound', 'skip', 'skip'] }))).toEqual({
			ok: true,
			data: { controls: ['skip', 'sound'] }
		});
	expect(app.rooms.host(app.activeRoomId)?.grants).toEqual({ [sam.id]: ['skip', 'sound'] });
	await grant(maya.cookies, sam.id, { controls: [] });
	expect(app.rooms.host(app.activeRoomId)?.grants).toBeUndefined();
	expect(gate(app, sam.id, 'skip')).toBe(false);
});

test('not the host: a guest is 403; not joined and an admin session alone are 401; nothing is written', async () => {
	const { app, sam, priya } = await lockedRoom();
	const admin = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	const guest = await grant(sam.cookies, priya.id, { controls: ['skip'] });
	expect(guest.status).toBe(403);
	expect(await guest.json()).toMatchObject({ ok: false, code: 'forbidden' });
	for (const cookies of [jar({}), admin]) {
		const res = await grant(cookies, priya.id, { controls: ['skip'] });
		expect(res.status).toBe(401);
		expect(await res.json()).toMatchObject({ ok: false, code: 'not_joined' });
	}
	// An admin session riding with a guest's session is that guest: still 403.
	const both = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0), [SESSION_COOKIE]: sam.token });
	expect((await grant(both, priya.id, { controls: ['skip'] })).status).toBe(403);
	expect(app.rooms.host(app.activeRoomId)?.grants).toBeUndefined();
});

test('a copied guest cookie is that guest: it can use their grant, and writes no grant, lock or host', async () => {
	const { app, maya, sam, priya } = await lockedRoom();
	await grant(maya.cookies, sam.id, { controls: ['skip'] });
	const copy = jar({ [SESSION_COOKIE]: sam.token });
	expect((await grant(copy, sam.id, { controls: ['skip', 'sound'] })).status).toBe(403);
	expect((await grant(copy, priya.id, { controls: ['skip'] })).status).toBe(403);
	expect((await putLocks(ev(copy, 'PUT', { locks: [], all: false }))).status).toBe(403);
	expect((await stop(ev(copy, 'DELETE'))).status).toBe(403);
	expect(app.rooms.host(app.activeRoomId)).toMatchObject({
		by: { singerId: maya.id },
		locks: ['skip', 'sound'],
		grants: { [sam.id]: ['skip'] }
	});
});

test('bad requests: a control past skip and sound is 400, yourself is 400, someone not in the room is 404', async () => {
	const { app, maya, sam } = await lockedRoom();
	for (const body of [{ controls: ['people'] }, { controls: ['host'] }, { controls: 'skip' }, {}, null])
		expect((await grant(maya.cookies, sam.id, body)).status).toBe(400);
	expect((await grant(maya.cookies, maya.id, { controls: ['skip'] })).status).toBe(400);
	const unknown = await grant(maya.cookies, 'nobody', { controls: ['skip'] });
	expect(unknown.status).toBe(404);
	expect(await unknown.json()).toMatchObject({ ok: false, code: 'not_found' });
	// Gone from the room (forgotten, as a Leave leaves them, with nothing queued): not theirs to hold.
	app.presence.forget(sam.id);
	expect((await grant(maya.cookies, sam.id, { controls: ['skip'] })).status).toBe(404);
	// Someone in another room on this box is not in this one.
	const other = app.singers.create('Ola', 1, T0, app.rooms.create(T0).id);
	app.presence.connect(other.id, T0);
	expect((await grant(maya.cookies, other.id, { controls: ['skip'] })).status).toBe(404);
	expect(app.rooms.host(app.activeRoomId)?.grants).toBeUndefined();
});

test('grants end with the host: Stop being host, its Undo, and a hand-over all leave none', async () => {
	const { app, maya, sam, priya } = await lockedRoom();
	await grant(maya.cookies, sam.id, { controls: ['skip'] });
	expect((await stop(ev(maya.cookies, 'DELETE'))).status).toBe(200);
	const restored = await take(ev(maya.cookies, 'POST', { restore: true }));
	expect(restored.status).toBe(200);
	expect(app.rooms.host(app.activeRoomId)).toMatchObject({ locks: ['skip', 'sound'] });
	expect(app.rooms.host(app.activeRoomId)?.grants).toBeUndefined();
	expect(gate(app, sam.id, 'skip')).toBe(false);

	await grant(maya.cookies, sam.id, { controls: ['skip'] });
	const inv = (await json(await handover(ev(maya.cookies, 'POST', { to: priya.id })))).data.invite;
	expect((await accept(ev(priya.cookies, 'POST', undefined, { id: inv.id }))).status).toBe(200);
	expect(app.rooms.host(app.activeRoomId)).toMatchObject({ by: { singerId: priya.id }, locks: ['skip', 'sound'] });
	expect(app.rooms.host(app.activeRoomId)?.grants).toBeUndefined();
	// The old host is a guest now, and can't write them either.
	expect((await grant(maya.cookies, sam.id, { controls: ['skip'] })).status).toBe(403);
});

test("a host's delete (the participant row going) takes the room's grants with the host", async () => {
	const { app, maya, sam } = await lockedRoom();
	await grant(maya.cookies, sam.id, { controls: ['skip'] });
	app.singers.delete(maya.id);
	expect(app.rooms.host(app.activeRoomId)).toBeNull();
	app.rooms.takeHost(app.activeRoomId, sam.id, T0);
	expect(app.rooms.host(app.activeRoomId)?.grants).toBeUndefined();
});

test("the host's state carries everyone's grants; anyone else sees only their own, the TV none", async () => {
	const { app, maya, sam, priya } = await lockedRoom();
	await grant(maya.cookies, sam.id, { controls: ['skip'] });
	await grant(maya.cookies, priya.id, { controls: ['sound'] });
	const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: [], media: [], online: [], away: [] };
	sync.singers = [maya, sam, priya].map((s, i) => ({
		id: s.id,
		displayName: `S${i}`,
		color: '#e5484d',
		slot: 1,
		joinedAt: T0
	}));
	const idle: PlaybackState = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	const as = (viewer: string | undefined) =>
		buildRoomSnapshot(
			sync,
			idle,
			factsFor({
				roomId: app.activeRoomId,
				code: 'ABC123',
				viewer,
				tvStatus: 'none',
				now: app.now(),
				cheers: EMPTY_CHEERS,
				host: app.rooms.host(app.activeRoomId),
				handover: inviteViews(app as never),
				started: true,
				canKey: true,
				cap: 20,
				phase: WARMUP,
				recap: nothingSung(0)
			})
		);
	expect(as(maya.id).room.host?.grants).toEqual({ [sam.id]: ['skip'], [priya.id]: ['sound'] });
	expect(as(sam.id).room.host?.grants).toEqual({ [sam.id]: ['skip'] });
	expect(as(priya.id).room.host?.grants).toEqual({ [priya.id]: ['sound'] });
	expect(as(undefined).room.host).not.toHaveProperty('grants');
	// The person's own capabilities read the same canRoom() the server decides with.
	expect(as(sam.id).me.capabilities).toMatchObject({ skip: 'yes', sound: 'locked' });
	expect(as(priya.id).me.capabilities).toMatchObject({ skip: 'locked', sound: 'yes' });
});
