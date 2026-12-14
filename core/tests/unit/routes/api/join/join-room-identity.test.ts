// D-33 contract test: POST /api/join (`JoinRequest` -> `ApiOk<JoinResult>`), through the real handler against real
// repositories. Pinned: the join lands in the room its code names and sets exactly ONE cookie (the session one; a room
// is never read from a client value, $lib/server/realtime/room-scope); a returning join is proved by cookies only
// (R1); a repeated `opId` gets its first answer (D-20); and every refusal D-33 lists.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { routeEvent } from '../../../server/http/route-event';
import { POST } from '$routes/api/join/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { NightLog } from '$lib/server/nights/repository';
import { nightEndedFor } from '$lib/server/singers/leave';
import { migratedDb } from '$lib/server/db/test-db';
import type { JoinResult } from '$lib/contract/join';
import type { ApiError, ServerEvent } from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const active = rooms.ensureActive(1);
	const published: ServerEvent[] = [];
	const app = {
		db,
		rooms,
		activeRoomId: active.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		state: new AuthoritativeState(),
		settings: new SettingsRepository(db),
		nights: new NightLog(db),
		outbox: quietOutbox(),
		now: () => NOW,
		publish: (e: ServerEvent) => void published.push(e)
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, active, published };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	delete process.env.ENCORE_MAX_PHONES;
});

/** A cookie jar that records every set(), so a test sees what the handler stored; later reads see the sets. */
function cookieJar(initial: Record<string, string> = {}) {
	const set: Record<string, string> = {};
	const all = { ...initial };
	return {
		jar: {
			get: (k: string) => all[k],
			set: (k: string, v: string) => {
				set[k] = v;
				all[k] = v;
			},
			delete: () => {}
		},
		set
	};
}

let n = 0;
const opId = () => `op-${++n}`;
/** One join, from its own address unless one is named: the per-address limit has its own test (rate-limit.test.ts).
 *  A replay test names the address, since a replay is bound to its caller's. */
function post(body: unknown, jar = cookieJar().jar, address = `10.1.0.${++n}`) {
	const url = new URL('http://x/api/join');
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', host: 'x' },
		body: JSON.stringify(body)
	});
	return POST(routeEvent({ request, cookies: jar, url, getClientAddress: () => address }) as never);
}
const MAYA = '10.1.1.1';
const ok = async (r: Response) => ((await r.json()) as { data: JoinResult }).data;
const err = async (r: Response) => (await r.json()) as ApiError;

test('a first-time join lands in the room its code names, returns `me`, and sets only the session cookie', async () => {
	const { app, published } = installApp();
	const other = app.rooms.create(2);
	const { jar, set } = cookieJar();
	const res = await post({ code: other.code, opId: opId(), name: '  Maya ', slot: 4 }, jar);
	expect(res.status).toBe(200);
	const { me } = await ok(res);
	expect(me).toMatchObject({ name: 'Maya', slot: 4, isHost: false, isAdmin: false, kept: false });
	expect(app.singers.byId(me.singerId)?.roomId).toBe(other.id);
	expect(Object.keys(set)).toEqual([SESSION_COOKIE]);
	expect(app.singers.bySessionToken(set[SESSION_COOKIE])?.id).toBe(me.singerId);
	// The room and TV hear the join (today's frame, unchanged).
	expect(published).toContainEqual(expect.objectContaining({ type: 'singer:joined' }));
});

test('a repeat of the same opId within 10 min returns the same result and makes no second singer (D-20)', async () => {
	const { app, active } = installApp();
	const id = opId();
	const first = await ok(await post({ code: active.code, opId: id, name: 'Maya', slot: 1 }, undefined, MAYA));
	const again = await post({ code: active.code, opId: id, name: 'Maya', slot: 1 }, undefined, MAYA);
	expect(again.status).toBe(200);
	expect(await ok(again)).toEqual(first);
	expect(app.singers.listPublic(active.id)).toHaveLength(1);
});

test('a retry whose Set-Cookie landed but whose body was lost already holds the token: it gets the first answer', async () => {
	const { app, active } = installApp();
	const { jar, set } = cookieJar();
	const first = await ok(await post({ code: active.code, opId: 'lost-body', name: 'Maya', slot: 1 }, jar, MAYA));
	// The jar now carries the new encore_singer, so the request no longer hashes as the first one did.
	const again = await post({ code: active.code, opId: 'lost-body', name: 'Maya', slot: 1 }, jar, MAYA);
	expect(again.status).toBe(200);
	expect(await ok(again)).toEqual(first);
	expect(app.singers.bySessionToken(set[SESSION_COOKIE])?.id).toBe(first.me.singerId);
	expect(app.singers.listPublic(active.id)).toHaveLength(1);
});

test("a known opId is no credential: another phone, body or address replaying it never gets the first phone's token", async () => {
	const { app, active } = installApp();
	const a = cookieJar();
	await post({ code: active.code, opId: 'shared-op', name: 'Maya', slot: 1 }, a.jar, MAYA);
	const mayaToken = a.set[SESSION_COOKIE];
	// Phone B on the same address, no cookies, claims a returning join: no proof, so 401 and no cookie.
	const b = cookieJar();
	const fromB = await post({ code: active.code, opId: 'shared-op', returning: true }, b.jar, MAYA);
	expect(fromB.status).toBe(401);
	expect(b.set[SESSION_COOKIE]).toBeUndefined();
	// Phone C on the same address, another name: a fresh join of its own.
	const c = cookieJar();
	const fromC = await post({ code: active.code, opId: 'shared-op', name: 'Eve', slot: 2 }, c.jar, MAYA);
	expect(fromC.status).toBe(200);
	expect(c.set[SESSION_COOKIE]).not.toBe(mayaToken);
	expect((await ok(fromC)).me.name).toBe('Eve');
	// The same body from another address: a fresh join, so Maya's name is taken.
	const d = cookieJar();
	const fromD = await post({ code: active.code, opId: 'shared-op', name: 'Maya', slot: 1 }, d.jar, '10.9.9.9');
	expect(fromD.status).toBe(409);
	expect(d.set[SESSION_COOKIE]).toBeUndefined();
	// Maya's own retry still gets her first answer.
	const retry = cookieJar();
	await post({ code: active.code, opId: 'shared-op', name: 'Maya', slot: 1 }, retry.jar, MAYA);
	expect(retry.set[SESSION_COOKIE]).toBe(mayaToken);
	expect(app.singers.listPublic(active.id).map((s) => s.displayName)).toEqual(['Maya', 'Eve']);
});

test('two phones typing the same name: the first wins, the second gets 409 duplicate with detail.name', async () => {
	const { active } = installApp();
	expect((await post({ code: active.code, opId: opId(), name: 'Maya', slot: 1 })).status).toBe(200);
	const second = await post({ code: active.code, opId: opId(), name: 'maya ', slot: 2 });
	expect(second.status).toBe(409);
	expect(await err(second)).toEqual({ ok: false, code: 'duplicate', retryable: false, detail: { name: 'maya' } });
});

test('a returning join needs cookie proof: none is 401 not_joined; a body name never stands in for one (R1)', async () => {
	const { app, active } = installApp();
	const { person } = app.people.create('Theo', 3, NOW);
	const res = await post({ code: active.code, opId: opId(), returning: true, name: 'Theo', slot: 3 });
	expect(res.status).toBe(401);
	expect(await err(res)).toEqual({ ok: false, code: 'not_joined', retryable: false });
	expect(app.singers.byPerson(person.id)).toHaveLength(0);
});

test('a returning join with the device cookie joins as the kept person and rotates the device token', async () => {
	const { app, active } = installApp();
	const { person, token } = app.people.create('Theo', 3, NOW);
	const { jar, set } = cookieJar({ encore_device: token });
	const res = await post({ code: active.code, opId: opId(), returning: true, name: 'Someone else', slot: 9 }, jar);
	expect(res.status).toBe(200);
	const { me } = await ok(res);
	// `name` and `slot` in the body are ignored: the person comes from the cookie.
	expect(me).toMatchObject({ name: 'Theo', slot: 3, personId: person.id, kept: true });
	expect(set.encore_device).toBeString();
	expect(set.encore_device).not.toBe(token);
});

test("a returning join with this phone's own singer cookie gets the same singer back, nothing new minted", async () => {
	const { app, active } = installApp();
	const { jar } = cookieJar();
	const first = await ok(await post({ code: active.code, opId: opId(), name: 'Dana', slot: 3 }, jar));
	const back = await post({ code: active.code, opId: opId(), returning: true }, jar);
	expect(back.status).toBe(200);
	expect((await ok(back)).me.singerId).toBe(first.me.singerId);
	expect(app.singers.listPublic(active.id)).toHaveLength(1);
});

test('400 bad_request for a missing or malformed code, opId, name or slot', async () => {
	const { active } = installApp();
	const code = active.code;
	for (const body of [
		{ opId: opId(), name: 'Maya', slot: 1 },
		{ code: 'ABC', opId: opId(), name: 'Maya', slot: 1 },
		{ code, name: 'Maya', slot: 1 },
		{ code, opId: opId(), slot: 1 },
		{ code, opId: opId(), name: '   ', slot: 1 },
		{ code, opId: opId(), name: 'x'.repeat(17), slot: 1 },
		{ code, opId: opId(), name: 'Maya' },
		{ code, opId: opId(), name: 'Maya', slot: 11 },
		{ code, opId: opId(), name: 'Maya', slot: 1.5 },
		{ code, opId: opId(), returning: 'yes' },
		[],
		null
	]) {
		const res = await post(body);
		expect(res.status, JSON.stringify(body)).toBe(400);
		expect((await err(res)).code).toBe('bad_request');
	}
	// 16 UTF-16 units is the most a name may be.
	expect((await post({ code, opId: opId(), name: 'x'.repeat(16), slot: 1 })).status).toBe(200);
});

test('404 not_found for a code naming no room, 410 code_expired for a rotated-away one; neither sets a cookie', async () => {
	const { app, active } = installApp();
	const { jar, set } = cookieJar();
	const missing = await post({ code: 'ZZZZZZ', opId: opId(), name: 'Kai', slot: 1 }, jar);
	expect(missing.status).toBe(404);
	expect((await err(missing)).code).toBe('not_found');
	const old = active.code;
	app.rooms.rotateCode(active.id, NOW);
	const expired = await post({ code: old, opId: opId(), name: 'Kai', slot: 1 }, jar);
	expect(expired.status).toBe(410);
	expect(await err(expired)).toEqual({ ok: false, code: 'code_expired', retryable: false });
	expect(Object.keys(set)).toEqual([]);
});

test('409 room_full carries detail.cap from the server (D-18)', async () => {
	const { app, active } = installApp();
	process.env.ENCORE_MAX_PHONES = '1';
	const first = await ok(await post({ code: active.code, opId: opId(), name: 'Maya', slot: 1 }));
	app.presence.connect(first.me.singerId);
	const res = await post({ code: active.code, opId: opId(), name: 'Dana', slot: 2 });
	expect(res.status).toBe(409);
	expect(await err(res)).toEqual({ ok: false, code: 'room_full', retryable: true, detail: { cap: '1' } });
});

test('#4740: a phone online through End the night gets a new singer of tonight on Join again, not its old seat', async () => {
	const { app, active, published } = installApp();
	const { jar, set } = cookieJar();
	const first = (await ok(await post({ code: active.code, opId: opId(), name: 'Maya', slot: 3 }, jar))).me;
	const oldToken = set[SESSION_COOKIE];
	// Her phone stays open through the close, so she is still here in the next party.
	app.presence.connect(first.singerId);
	app.nights.close(active.id, NOW + 1);
	Object.assign(app, { now: () => NOW + 2 });
	const res = await post({ code: active.code, opId: opId(), returning: true }, jar);
	expect(res.status).toBe(200);
	const { me } = await ok(res);
	expect(me.singerId).not.toBe(first.singerId);
	expect(me).toMatchObject({ name: 'Maya', slot: 3 });
	expect(app.singers.bySessionToken(oldToken)).toBeNull();
	const tonight = app.singers.bySessionToken(set[SESSION_COOKIE]);
	expect(tonight?.id).toBe(me.singerId);
	// The singer Leave reads is tonight's, so it isn't 410 room_ended.
	expect(nightEndedFor(app as never, tonight!)).toBe(false);
	expect(published).toContainEqual({ type: 'singer:left', singerId: first.singerId });
});

test('#4740 review: a repeated opId whose session has ended since joins again rather than hand back a dead token', async () => {
	const { app, active } = installApp();
	const id = opId();
	const first = (await ok(await post({ code: active.code, opId: id, name: 'Maya', slot: 1 }, undefined, MAYA))).me;
	// She left (or was removed) before the retry landed.
	app.singers.endSession(first.singerId);
	app.presence.forget(first.singerId);
	const { jar, set } = cookieJar();
	const again = (await ok(await post({ code: active.code, opId: id, name: 'Maya', slot: 1 }, jar, MAYA))).me;
	expect(again.singerId).not.toBe(first.singerId);
	expect(app.singers.bySessionToken(set[SESSION_COOKIE])?.id).toBe(again.singerId);
});
