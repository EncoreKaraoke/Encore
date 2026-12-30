// #6162 (AT-SET-12): a kept person whose ask to take host goes unanswered for 2:00, on the server's clock, may take
// host. Only with this phone's kept device: a copied session cookie alone is refused. Answering (a hand-over invite),
// a new host, or Cancel voids the ask.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository, DEVICE_COOKIE } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { TAKEOVER_MS } from '$lib/server/rooms/host-service';
import { POST as take, DELETE as stop } from '$routes/api/room/host/+server';
import { POST as ask, DELETE as unask } from '$routes/api/room/host/ask/+server';
import { PUT as putLocks } from '$routes/api/room/host/locks/+server';
import { POST as handover } from '$routes/api/room/host/handover/+server';
import type { RoomNotice } from '$lib/contract/socket';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const notices: RoomNotice[] = [];
	const clock = { t: T0 };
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
		publish: () => {},
		outbox: { ...quietOutbox(), roomChanged: (...n: RoomNotice[]) => void notices.push(...n) },
		now: () => clock.t
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, notices, clock };
}
type App = ReturnType<typeof installApp>['app'];
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set: () => {}, delete: () => {} });
type Who = { id: string; session: string; device?: string; cookies: unknown };
/** A guest with a session cookie only. */
function guest(app: App, name: string): Who {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	app.presence.connect(s.id, T0);
	return { id: s.id, session: s.sessionToken, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}
/** A kept person on their own phone: the session's singer is theirs, and the device cookie names them. */
function kept(app: App, name: string): Who {
	const { person, token } = app.people.create(name, 1, T0);
	const s = app.singers.create(name, 1, T0, app.activeRoomId, person.id);
	app.presence.connect(s.id, T0);
	const cookies = jar({ [SESSION_COOKIE]: s.sessionToken, [DEVICE_COOKIE]: token });
	return { id: s.id, session: s.sessionToken, device: token, cookies };
}
const req = (method: string, body?: unknown) =>
	new Request('http://192.168.1.20:3000/api/room/host', {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
type Fn = (e: never) => Response | Promise<Response>;
const call = (fn: Fn, who: { cookies: unknown }, method: string, body?: unknown) =>
	fn(
		routeEvent({ cookies: who.cookies, request: req(method, body), url: new URL(req(method).url), params: {} }) as never
	);
const json = async (r: Response) =>
	(await r.json()) as { ok: boolean; code?: string; detail?: Record<string, string>; data?: any };
const takeover = (who: { cookies: unknown }) => call(take, who, 'POST', { takeover: true });
const iso = (ms: number) => new Date(ms).toISOString();

test('#6162: a kept asker gets takeAt from the server clock, and takes host at 2:00, not a second before', async () => {
	const { app, notices, clock } = installApp();
	const maya = guest(app, 'Maya');
	const ana = kept(app, 'Ana');
	await call(take, maya, 'POST');
	await call(putLocks, maya, 'PUT', { locks: ['skip'], all: true });
	clock.t += 1_000;
	const asked = await json(await call(ask, ana, 'POST', { control: 'host' }));
	expect(asked).toEqual({ ok: true, data: { takeAt: iso(clock.t + TAKEOVER_MS) } });
	// A reload asks again: the cooldown names the same time.
	clock.t += 30_000;
	expect(await json(await call(ask, ana, 'POST', { control: 'host' }))).toMatchObject({
		code: 'cooldown',
		detail: { takeAt: asked.data.takeAt }
	});
	clock.t = Date.parse(asked.data.takeAt) - 1;
	const early = await takeover(ana);
	expect(early.status).toBe(429);
	expect(await json(early)).toMatchObject({ code: 'cooldown', detail: { takeAt: asked.data.takeAt } });
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
	clock.t += 1;
	const took = await json(await takeover(ana));
	expect(took.data.host).toMatchObject({ by: { singerId: ana.id }, locks: [], all: false, since: iso(clock.t) });
	expect(notices.at(-1)).toMatchObject({ key: 'notice.host', by: { singerId: ana.id }, at: iso(clock.t) });
	// The ask is spent: Maya taking host back and Ana trying again is a plain 409.
	await call(stop, ana, 'DELETE');
	await call(take, maya, 'POST');
	expect((await takeover(ana)).status).toBe(409);
});

test('#6162: a copied session cookie without the kept device is refused, and gets no count', async () => {
	const { app, clock } = installApp();
	const maya = guest(app, 'Maya');
	const ana = kept(app, 'Ana');
	await call(take, maya, 'POST');
	const copy = { cookies: jar({ [SESSION_COOKIE]: ana.session }) };
	expect(await json(await call(ask, copy, 'POST', { control: 'host' }))).toEqual({ ok: true, data: {} });
	clock.t += TAKEOVER_MS;
	const r = await takeover(copy);
	expect(r.status).toBe(403);
	expect(await json(r)).toMatchObject({ code: 'forbidden' });
	// Another person's device beside her session is not her either.
	const bo = kept(app, 'Bo');
	const mixed = { cookies: jar({ [SESSION_COOKIE]: ana.session, [DEVICE_COOKIE]: bo.device! }) };
	expect((await takeover(mixed)).status).toBe(403);
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(maya.id);
	// Her own phone still may: the ask was hers, whichever cookie sent it.
	expect((await takeover(ana)).status).toBe(200);
});

test('#6162: a guest with no kept device gets no count and cannot take over', async () => {
	const { app, clock } = installApp();
	const maya = guest(app, 'Maya');
	const sam = guest(app, 'Sam');
	await call(take, maya, 'POST');
	expect(await json(await call(ask, sam, 'POST', { control: 'host' }))).toEqual({ ok: true, data: {} });
	clock.t += TAKEOVER_MS;
	expect((await takeover(sam)).status).toBe(403);
	expect((await takeover({ cookies: jar({}) })).status).toBe(401);
});

test('#6162: a hand-over invite to the asker answers the ask; a new host or Cancel voids it', async () => {
	const { app, clock } = installApp();
	const maya = guest(app, 'Maya');
	const ana = kept(app, 'Ana');
	const bo = kept(app, 'Bo');
	await call(take, maya, 'POST');
	await call(ask, ana, 'POST', { control: 'host' });
	await call(ask, bo, 'POST', { control: 'host' });
	// Maya answers Ana with a hand-over (whatever Ana does with it), and Bo cancels.
	await call(handover, maya, 'POST', { to: ana.id });
	expect(await json(await call(unask, bo, 'DELETE'))).toEqual({ ok: true, data: {} });
	clock.t += TAKEOVER_MS;
	expect(await json(await takeover(ana))).toMatchObject({ code: 'host_taken', detail: { host: maya.id } });
	expect((await takeover(bo)).status).toBe(409);
	// Cancel keeps the cooldown: no fresh nudge, and no count, inside it.
	clock.t -= 1;
	const again = await json(await call(ask, bo, 'POST', { control: 'host' }));
	expect(again).toMatchObject({ ok: false, code: 'cooldown' });
	expect(again.detail).toBeUndefined();

	// An ask of an earlier host doesn't carry to the next one.
	const { app: app2, clock: c2 } = installApp();
	const lee = guest(app2, 'Lee');
	const kim = guest(app2, 'Kim');
	const cy = kept(app2, 'Cy');
	await call(take, lee, 'POST');
	await call(ask, cy, 'POST', { control: 'host' });
	await call(stop, lee, 'DELETE');
	c2.t += 1;
	await call(take, kim, 'POST');
	c2.t += TAKEOVER_MS;
	expect(await json(await takeover(cy))).toMatchObject({ code: 'host_taken', detail: { host: kim.id } });
});

test('#6162: takeover with no host is stale; the host asking it is the same state', async () => {
	const { app } = installApp();
	const maya = kept(app, 'Maya');
	expect((await takeover(maya)).status).toBe(409);
	await call(take, maya, 'POST');
	expect(await json(await takeover(maya))).toMatchObject({ ok: true, data: { host: { by: { singerId: maya.id } } } });
});
