// Keep me, the returning one-tap join, sign out other phones, delete me and server-side expiry (proposal 30, PR 2).
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { createHash } from 'node:crypto';
import { eq, isNotNull } from 'drizzle-orm';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import {
	PeopleRepository,
	DEVICE_COOKIE,
	DEVICE_COOKIE_SECURE,
	DEVICE_IDLE_MS,
	ROTATION_GRACE_MS
} from '$lib/server/people/repository';
import { dailyPersonPrune, PERSON_PRUNE_EVERY_MS, pruneIdlePeople } from '$lib/server/people/keep';
import { RoomRepository } from '$lib/server/rooms/repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { createSigner } from '$lib/server/signed-token';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { participants, people, personDevices } from '$lib/server/db/schema';
import { handle } from '$routes/../hooks.server';
import { POST as keepPost, DELETE as deleteMe } from '$routes/api/me/keep/+server';
import { DELETE as signOutOthers } from '$routes/api/me/sessions/others/+server';
import { POST as joinPost } from '$routes/api/join/+server';
import { GET as preview } from '$routes/api/join/[code]/+server';
import type { MeView, ServerEvent } from '$lib/contract';
import type { JoinPreview } from '$lib/contract/join';
import { joinBody } from '$test';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	seedRows(db, { rooms: ['an-earlier-room'] });
	const published: ServerEvent[] = [];
	const released: string[] = [];
	const app = {
		db,
		checks: { phoneJoined: async () => {} },
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-test'),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		signer: createSigner(),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		publish: (e: ServerEvent) => published.push(e),
		outbox: { ...quietOutbox(), releaseSinger: (id: string) => void released.push(id) },
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room, published, released };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	delete process.env.ENCORE_PUBLIC_ORIGIN;
});

/** One phone's cookie jar, recording every set. */
function phone(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	const sets: { name: string; value: string; opts: Record<string, unknown> }[] = [];
	return {
		values,
		sets,
		cookies: {
			get: (n: string) => values.get(n),
			set: (name: string, value: string, opts: Record<string, unknown>) => {
				sets.push({ name, value, opts });
				values.set(name, value);
			},
			delete: (n: string) => void values.delete(n)
		}
	};
}
type Phone = ReturnType<typeof phone>;

function event(path: string, method: string, p: Phone, body?: unknown, headers: Record<string, string> = {}) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: {
			host: '192.168.1.20:3000',
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
			...headers
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({
		request,
		url,
		cookies: p.cookies,
		route: { id: path },
		getClientAddress: () => '192.168.1.50'
	}) as never;
}

/** `GET /api/join/{code}` as this phone sees it (D-33); `you` is who its cookies say it is. */
async function previewOf(code: string, p: Phone): Promise<JoinPreview> {
	const ev = event(`/api/join/${code}`, 'GET', p) as unknown as Record<string, unknown>;
	const res = await preview({ ...ev, params: { code } } as never);
	return ((await res.json()) as { data: JoinPreview }).data;
}

/** A guest who has sung, holding tonight's singer cookie. */
function sungGuest(app: ReturnType<typeof installApp>['app'], name = 'Theo') {
	const s = app.singers.create(name, 1, app.now(), app.activeRoomId);
	app.singers.markSang(s.id, app.now());
	return { singer: s, p: phone({ [SESSION_COOKIE]: s.sessionToken }) };
}

test('D-34: Keep me is offered at any time, before any song', async () => {
	const { app } = installApp();
	const s = app.singers.create('Ana', 3, T0, app.activeRoomId);
	const res = await keepPost(event('/api/me/keep', 'POST', phone({ [SESSION_COOKIE]: s.sessionToken })));
	expect(res.status).toBe(200);
	expect(app.db.select().from(people).all()).toHaveLength(1);
});

test('Keep me sets a hashed, HttpOnly, Lax device cookie and swaps the singer token', async () => {
	const { app } = installApp();
	const { singer, p } = sungGuest(app);
	const res = await keepPost(event('/api/me/keep', 'POST', p));
	expect(res.status).toBe(200);
	const { ok, data } = (await res.json()) as { ok: boolean; data: MeView };
	expect(ok).toBe(true);
	expect(data).toMatchObject({ singerId: singer.id, kept: true, hasLogin: false });

	const device = p.sets.find((c) => c.name === DEVICE_COOKIE)!;
	expect(device.opts).toMatchObject({
		httpOnly: true,
		sameSite: 'lax',
		secure: false,
		path: '/',
		maxAge: 365 * 86_400
	});
	expect(device.value.length).toBeGreaterThanOrEqual(43);
	const [row] = app.db.select().from(personDevices).all();
	expect(row!.tokenHash).not.toBe(device.value);
	expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);

	// A copy of the old singer cookie no longer resolves; the new one is the kept person.
	expect(app.singers.bySessionToken(singer.sessionToken)).toBeNull();
	expect(app.singers.bySessionToken(p.values.get(SESSION_COOKIE))?.personId).toBe(row!.personId);
	expect(data.personId).toBe(row!.personId);
	// Keep on a phone already kept is a no-op 200 with the current MeView, not an error; no second person.
	const again = await keepPost(event('/api/me/keep', 'POST', p));
	expect(again.status).toBe(200);
	expect(((await again.json()) as { data: MeView }).data).toMatchObject({ kept: true, personId: row!.personId });
	expect(app.db.select().from(people).all()).toHaveLength(1);
});

test('D-34: Keep needs no live room session, so it still works after the room has closed (/ended, D-39)', async () => {
	const { app } = installApp();
	const ended = app.singers.create('Mo', 4, T0, 'an-earlier-room');
	const res = await keepPost(event('/api/me/keep', 'POST', phone({ [SESSION_COOKIE]: ended.sessionToken })));
	expect(res.status).toBe(200);
	expect(((await res.json()) as { data: MeView }).data).toMatchObject({ singerId: ended.id, kept: true });
});

test('D-34: Keep is 403 forbidden with no session, or where this phone cannot prove the person', async () => {
	const { app } = installApp();
	expect((await keepPost(event('/api/me/keep', 'POST', phone()))).status).toBe(403);
	// Kept on another phone: this one has the singer cookie but not the device, so Keep would make a second person.
	const theo = sungGuest(app, 'Theo');
	await keepPost(event('/api/me/keep', 'POST', theo.p));
	const elsewhere = phone({ [SESSION_COOKIE]: theo.p.values.get(SESSION_COOKIE)! });
	expect((await keepPost(event('/api/me/keep', 'POST', elsewhere))).status).toBe(403);
	expect(app.db.select().from(people).all()).toHaveLength(1);
});

test('over HTTPS the device cookie is __Host- and Secure', async () => {
	process.env.ENCORE_PUBLIC_ORIGIN = 'https://karaoke.example';
	const { app } = installApp();
	const { p } = sungGuest(app);
	await keepPost(event('/api/me/keep', 'POST', p));
	const device = p.sets.find((c) => c.name === DEVICE_COOKIE_SECURE)!;
	expect(device.opts).toMatchObject({ secure: true, path: '/' });
	expect(p.sets.some((c) => c.name === DEVICE_COOKIE)).toBe(false);
});

/** Keep a guest, then end the night: the phone holds only its device cookie. */
async function keptPhone(app: ReturnType<typeof installApp>['app'], name = 'Theo') {
	const { p } = sungGuest(app, name);
	await keepPost(event('/api/me/keep', 'POST', p));
	return phone({ [DEVICE_COOKIE]: p.values.get(DEVICE_COOKIE)! });
}

test('a kept phone is welcomed back and joins in one tap as its person', async () => {
	const { app, room, published } = installApp();
	const p = await keptPhone(app);
	// Last night's singer is gone from the room, so the name is free again.
	app.presence = new PresenceTracker();

	expect((await previewOf(room.code, p)).you).toEqual({ name: 'Theo', slot: 1 });

	const res = await joinPost(event('/api/join', 'POST', p, joinBody(room.code, { returning: true })));
	expect(res.status).toBe(200);
	const { me } = ((await res.json()) as { data: { me: { name: string; personId?: string; kept: boolean } } }).data;
	// The phone's own `me` names its person; nothing of the person reaches the room.
	expect(me).toMatchObject({ name: 'Theo', kept: true });
	const tonight = app.singers.bySessionToken(p.values.get(SESSION_COOKIE))!;
	const [person] = app.db.select().from(people).all();
	expect(tonight.personId).toBe(person!.id);
	// No person, device or token ever reaches the room.
	expect(JSON.stringify(published)).not.toMatch(/personId|person_id|sessionToken|deviceId/);
	expect(JSON.stringify(app.singers.listPublic(app.activeRoomId))).not.toMatch(/personId|sessionToken/);
});

test('the name is never a credential: a phone without the device cookie is not welcomed back', async () => {
	const { app, room } = installApp();
	await keptPhone(app);
	const stranger = phone();
	expect((await previewOf(room.code, stranger)).you).toBeUndefined();
	// D-33 never reads a name on a return, so a typed name cannot claim the person.
	const named = { ...joinBody(room.code, { returning: true }), name: 'Theo', slot: 1 };
	const res = await joinPost(event('/api/join', 'POST', stranger, named));
	expect(res.status).toBe(401);
	const forged = phone({ [DEVICE_COOKIE]: 'not-a-real-device-token-at-all-000000000' });
	expect((await joinPost(event('/api/join', 'POST', forged, joinBody(room.code, { returning: true })))).status).toBe(
		401
	);
});

test('a device unused for 180 days is signed out on the server and pruned with its person', async () => {
	const { app, room } = installApp();
	const p = await keptPhone(app);
	app.clock = T0 + DEVICE_IDLE_MS;
	expect((await joinPost(event('/api/join', 'POST', p, joinBody(room.code, { returning: true })))).status).toBe(401);
	expect((await previewOf(room.code, p)).you).toBeUndefined();

	pruneIdlePeople(app as never);
	expect(app.db.select().from(people).all()).toEqual([]);
	expect(app.db.select().from(personDevices).all()).toEqual([]);
	expect(app.db.select().from(participants).where(isNotNull(participants.personId)).all()).toEqual([]);
});

test('the idle prune runs on the tick once a day, not only at boot', async () => {
	const { app } = installApp();
	await keptPhone(app);
	// The last prune ran a moment before the device went idle; the next waits a day.
	const tick = dailyPersonPrune(app as never, T0 + DEVICE_IDLE_MS - 1);
	app.clock = T0 + DEVICE_IDLE_MS;
	tick();
	expect(app.db.select().from(people).all()).toHaveLength(1);
	app.clock = T0 + DEVICE_IDLE_MS - 1 + PERSON_PRUNE_EVERY_MS;
	tick();
	expect(app.db.select().from(people).all()).toEqual([]);
});

test("a returning join rotates the device token, so a thief's copy dies once the grace has passed", async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const thief = phone({ [DEVICE_COOKIE]: owner.values.get(DEVICE_COOKIE)! });
	const before = owner.values.get(DEVICE_COOKIE)!;

	expect((await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })))).status).toBe(
		200
	);
	const after = owner.values.get(DEVICE_COOKIE)!;
	expect(after).not.toBe(before);
	expect(owner.sets.find((c) => c.name === DEVICE_COOKIE && c.value === after)?.opts).toMatchObject({
		httpOnly: true,
		sameSite: 'lax'
	});

	app.clock = T0 + ROTATION_GRACE_MS;
	expect((await previewOf(room.code, thief)).you).toBeUndefined();
	const res = await joinPost(event('/api/join', 'POST', thief, joinBody(room.code, { returning: true })));
	expect(res.status).toBe(401);
});

/** The same phone with its cookies as they are now, for a request whose response never arrives. */
const lostResponse = (p: Phone) => phone(Object.fromEntries(p.values));
const deviceRow = (app: ReturnType<typeof installApp>['app']) => app.db.select().from(personDevices).all()[0]!;

test('a join whose response is lost: the retry inside the grace gets the current token and joins as the person', async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const lost = lostResponse(owner);
	expect((await joinPost(event('/api/join', 'POST', lost, joinBody(room.code, { returning: true })))).status).toBe(200);
	const rotated = lost.values.get(DEVICE_COOKIE)!;
	const hashAfterRotation = deviceRow(app).tokenHash;

	app.clock = T0 + ROTATION_GRACE_MS - 1;
	const retry = await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })));
	expect(retry.status).toBe(200);
	expect(((await retry.json()) as { data: { me: { name: string } } }).data.me.name).toBe('Theo');
	// The retry is answered with the token the lost response carried, and nothing rotates again.
	expect(owner.values.get(DEVICE_COOKIE)).toBe(rotated);
	expect(deviceRow(app).tokenHash).toBe(hashAfterRotation);
	expect(app.db.select().from(people).all()).toHaveLength(1);
	expect(app.singers.bySessionToken(owner.values.get(SESSION_COOKIE))?.personId).toBe(deviceRow(app).personId);
});

test('a lost response retried with the SAME opId gets the first answer and still the current device token', async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const body = joinBody(room.code, { returning: true });
	const lost = lostResponse(owner);
	const first = await joinPost(event('/api/join', 'POST', lost, body));
	const rotated = lost.values.get(DEVICE_COOKIE)!;
	const firstMe = ((await first.json()) as { data: { me: { singerId: string } } }).data.me;
	// D-20: the same opId replays the first result, so no second night is made, and inside the grace the replay
	// re-sends the device token the lost response carried.
	const retry = await joinPost(event('/api/join', 'POST', owner, body));
	expect(retry.status).toBe(200);
	expect(((await retry.json()) as { data: { me: { singerId: string } } }).data.me.singerId).toBe(firstMe.singerId);
	expect(owner.values.get(DEVICE_COOKIE)).toBe(rotated);
	expect(app.singers.bySessionToken(owner.values.get(SESSION_COOKIE))?.id).toBe(firstMe.singerId);
});

test('the previous token is refused once the grace has passed', async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	await joinPost(event('/api/join', 'POST', lostResponse(owner), joinBody(room.code, { returning: true })));
	app.clock = T0 + ROTATION_GRACE_MS;
	expect((await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })))).status).toBe(
		401
	);
	expect((await previewOf(room.code, owner)).you).toBeUndefined();
});

test("the first use of the new token ends the grace: a thief's copy is refused after the owner's next use", async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const thief = phone({ [DEVICE_COOKIE]: owner.values.get(DEVICE_COOKIE)! });
	expect((await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })))).status).toBe(
		200
	);
	// The owner's phone uses its new token once (the next scan, or the You tab), still inside the 10 minutes.
	expect((await previewOf(room.code, owner)).you?.name).toBe('Theo');
	expect(deviceRow(app).prevTokenHash).toBeNull();
	expect((await previewOf(room.code, thief)).you).toBeUndefined();
	expect((await joinPost(event('/api/join', 'POST', thief, joinBody(room.code, { returning: true })))).status).toBe(
		401
	);
});

test('two tabs joining on the same token end on one token and one person', async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const [tabA, tabB] = [lostResponse(owner), lostResponse(owner)];
	const [a, b] = await Promise.all([
		joinPost(event('/api/join', 'POST', tabA, joinBody(room.code, { returning: true }))),
		joinPost(event('/api/join', 'POST', tabB, joinBody(room.code, { returning: true })))
	]);
	expect([a.status, b.status]).toEqual([200, 200]);
	expect(tabA.values.get(DEVICE_COOKIE)).toBe(tabB.values.get(DEVICE_COOKIE));
	expect(app.db.select().from(people).all()).toHaveLength(1);
	expect(app.db.select().from(personDevices).all()).toHaveLength(1);
	expect((await previewOf(room.code, tabB)).you?.name).toBe('Theo');
});

test("the phone's /ws upgrade with the new token ends the grace, so a copy is refused a second after the join", async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const thief = phone({ [DEVICE_COOKIE]: owner.values.get(DEVICE_COOKIE)! });
	await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })));

	// The old token on a socket does not end anything; the new one does.
	app.people.seenOnSocket(`${DEVICE_COOKIE}=${thief.values.get(DEVICE_COOKIE)}`, app.now());
	expect(deviceRow(app).prevTokenHash).not.toBeNull();
	app.people.seenOnSocket(`encore_singer=x; ${DEVICE_COOKIE}=${owner.values.get(DEVICE_COOKIE)}`, app.now());
	expect(deviceRow(app)).toMatchObject({ prevTokenHash: null, prevValidUntil: null, rotationSalt: null });
	expect((await joinPost(event('/api/join', 'POST', thief, joinBody(room.code, { returning: true })))).status).toBe(
		401
	);
});

test('a grace that runs out unused leaves nothing that, with an old cookie, derives the live token', async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const old = owner.values.get(DEVICE_COOKIE)!;
	await joinPost(event('/api/join', 'POST', lostResponse(owner), joinBody(room.code, { returning: true })));
	expect(deviceRow(app).rotationSalt).not.toBeNull();

	// On the reaper tick.
	app.people.clearExpiredGrace(T0 + ROTATION_GRACE_MS - 1);
	expect(deviceRow(app).rotationSalt).not.toBeNull();
	app.people.clearExpiredGrace(T0 + ROTATION_GRACE_MS);
	const row = deviceRow(app);
	expect(row).toMatchObject({ prevTokenHash: null, prevValidUntil: null, rotationSalt: null });
	// Nothing left to derive from: no salt, and the old cookie's hash is nowhere in the table.
	expect(JSON.stringify(app.db.select().from(personDevices).all())).not.toContain(
		createHash('sha256').update(old).digest('hex')
	);
	expect(app.people.byDevice(old, T0 + ROTATION_GRACE_MS)).toBeNull();
});

test('an expired grace is also cleared the moment its old cookie is presented', async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	await joinPost(event('/api/join', 'POST', lostResponse(owner), joinBody(room.code, { returning: true })));
	app.clock = T0 + ROTATION_GRACE_MS;
	expect((await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })))).status).toBe(
		401
	);
	expect(deviceRow(app)).toMatchObject({ prevTokenHash: null, prevValidUntil: null, rotationSalt: null });
});

test("a returning join that rotates ends every night of its person, online or holding a turn, and nobody else's", async () => {
	const { app, room, released } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const personId = deviceRow(app).personId;
	const night = (name: string, pid: string | null = personId) =>
		app.singers.create(name, 1, app.now(), app.activeRoomId, pid);
	const queued = night('Theo q');
	const playing = night('Theo p');
	const online = night('Theo o');
	const idle = night('Theo i');
	const otherPerson = app.people.create('Ana', 2, app.now()).person.id;
	const anaIdle = night('Ana', otherPerson);
	const guestIdle = night('Bo', null);
	const entry = (id: string, singerId: string, status: 'queued' | 'playing') =>
		({ id, mediaId: 'm1', singerId, status, rotationSeq: 1, addedAt: 1 }) as never;
	app.state.hydrate([entry('e1', queued.id, 'queued'), entry('e2', playing.id, 'playing')], null);
	app.presence.connect(online.id);

	expect((await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })))).status).toBe(
		200
	);
	const alive = (s: { sessionToken: string }) => app.singers.bySessionToken(s.sessionToken) !== null;
	expect([queued, playing, online, idle].map(alive)).toEqual([false, false, false, false]);
	// Their sockets are closed, not only their cookies refused.
	expect(released).toEqual(expect.arrayContaining([queued.id, playing.id, online.id, idle.id]));
	expect([anaIdle, guestIdle].map(alive)).toEqual([true, true]);
	// The online night's socket stops counting, and a night whose turn still waits keeps its name until it is done.
	expect(app.presence.online()).not.toContain(online.id);
	expect(app.state.entries.map((e) => e.singerId)).toEqual([queued.id, playing.id]);
});

test("a grace use by itself ends only its own idle night, not the owner's live one (#1250)", async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const stale = lostResponse(owner);
	expect((await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })))).status).toBe(
		200
	);
	const tonight = app.singers.bySessionToken(owner.values.get(SESSION_COOKIE))!;
	app.presence.connect(tonight.id);
	// A copy of the token from before the rotation, inside its grace, returns. D-33 takes no name on a return, so it
	// meets the owner's live night holding "Theo" and is refused, and the owner's night is untouched.
	const res = await joinPost(event('/api/join', 'POST', stale, joinBody(room.code, { returning: true })));
	expect(res.status).toBe(409);
	expect(((await res.json()) as { code: string }).code).toBe('duplicate');
	expect(app.singers.bySessionToken(owner.values.get(SESSION_COOKIE))?.id).toBe(tonight.id);
});

test("an owner's return takes back the turn a copied cookie's night holds, and rotates so the copy can't come back", async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	app.presence = new PresenceTracker();
	const thief = phone({ [DEVICE_COOKIE]: owner.values.get(DEVICE_COOKIE)! });
	// The thief's night is in the room as Theo, with a queued turn holding the name.
	const stolen = app.singers.create('Theo', 1, app.now(), app.activeRoomId, deviceRow(app).personId);
	app.presence.connect(stolen.id);
	app.state.hydrate(
		[{ id: 'e1', mediaId: 'm1', singerId: stolen.id, status: 'queued', rotationSeq: 1, addedAt: 1 } as never],
		null
	);
	const before = owner.values.get(DEVICE_COOKIE)!;

	const back = await joinPost(event('/api/join', 'POST', owner, joinBody(room.code, { returning: true })));
	expect(back.status).toBe(200);
	expect(owner.values.get(DEVICE_COOKIE)).not.toBe(before);
	expect(app.singers.bySessionToken(stolen.sessionToken)).toBeNull();
	const singer = { id: ((await back.json()) as { data: { me: { singerId: string } } }).data.me.singerId };
	expect(app.state.entries.map((e) => e.singerId)).toEqual([singer.id]);

	// Past the grace the copy proves no one, even under another name.
	app.clock = T0 + ROTATION_GRACE_MS;
	expect((await joinPost(event('/api/join', 'POST', thief, joinBody(room.code, { returning: true })))).status).toBe(
		401
	);
});

test("sign out other phones also kills an unused copy of this phone's own cookie", async () => {
	const { app, room } = installApp();
	const { singer, p } = sungGuest(app);
	await keepPost(event('/api/me/keep', 'POST', p));
	// D-34: signing the others out is for a kept phone with a login.
	app.people.setLogin(app.singers.byId(singer.id)!.personId!, 'theo', 'hash', app.now());
	const thief = phone({ [DEVICE_COOKIE]: p.values.get(DEVICE_COOKIE)! });
	expect((await signOutOthers(event('/api/me/sessions/others', 'DELETE', p))).status).toBe(200);
	expect(p.values.get(DEVICE_COOKIE)).not.toBe(thief.values.get(DEVICE_COOKIE));
	app.clock = T0 + ROTATION_GRACE_MS;
	expect((await joinPost(event('/api/join', 'POST', thief, joinBody(room.code, { returning: true })))).status).toBe(
		401
	);
	expect((await previewOf(room.code, p)).you).toEqual({ name: 'Theo', slot: 1 });
});

test('a copy used first rotates the owner out once the grace has passed, which is how a theft shows', async () => {
	const { app, room } = installApp();
	const owner = await keptPhone(app);
	const thief = phone({ [DEVICE_COOKIE]: owner.values.get(DEVICE_COOKIE)! });
	expect((await joinPost(event('/api/join', 'POST', thief, joinBody(room.code, { returning: true })))).status).toBe(
		200
	);
	app.clock = T0 + ROTATION_GRACE_MS;
	expect((await previewOf(room.code, owner)).you).toBeUndefined();
});

test('a device used within 180 days stays', async () => {
	const { app } = installApp();
	await keptPhone(app);
	app.clock = T0 + DEVICE_IDLE_MS - 1;
	expect(app.people.pruneIdle(app.now())).toEqual([]);
	expect(app.db.select().from(personDevices).all()).toHaveLength(1);
});

test('sign out other phones revokes them on the server and ends their nights', async () => {
	const { app, room, released } = installApp();
	const { singer, p } = sungGuest(app);
	await keepPost(event('/api/me/keep', 'POST', p));
	const personId = app.singers.byId(singer.id)!.personId!;
	app.people.setLogin(personId, 'theo', 'hash', app.now());
	// Another phone of Theo's, kept and in the room, as pairing (PR 3) will add one.
	const other = app.people.create('Theo', 1, app.now());
	app.db.update(personDevices).set({ personId }).where(eq(personDevices.personId, other.person.id)).run();
	app.db.delete(people).where(eq(people.id, other.person.id)).run();
	const otherPhone = phone({ [DEVICE_COOKIE]: other.token });
	const otherNight = app.singers.create('Theo 2', 1, app.now(), app.activeRoomId, personId);

	const res = await signOutOthers(event('/api/me/sessions/others', 'DELETE', p));
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: { signedOut: 1 } });
	expect(app.singers.bySessionToken(otherNight.sessionToken)).toBeNull();
	expect(released).toContain(otherNight.id);
	expect(
		(await joinPost(event('/api/join', 'POST', otherPhone, joinBody(room.code, { returning: true })))).status
	).toBe(401);
	// This phone is untouched.
	expect(app.singers.bySessionToken(p.values.get(SESSION_COOKIE))?.id).toBe(singer.id);
});

test('#5036: Keep, Forget and Sign out other phones are writes on the shared bucket: 429 with Retry-After past 10', async () => {
	const { app } = installApp();
	const { singer, p } = sungGuest(app);
	await keepPost(event('/api/me/keep', 'POST', p));
	app.people.setLogin(app.singers.byId(singer.id)!.personId!, 'theo', 'hash', app.now());
	// Keep was the first; a repeat Keep is a no-op that still spends one.
	for (let i = 0; i < 4; i++) expect((await keepPost(event('/api/me/keep', 'POST', p))).status).toBe(200);
	for (let i = 0; i < 5; i++)
		expect((await signOutOthers(event('/api/me/sessions/others', 'DELETE', p))).status).toBe(200);
	const limited = await signOutOthers(event('/api/me/sessions/others', 'DELETE', p));
	expect(limited.status).toBe(429);
	expect(limited.headers.get('retry-after')).toBe('6');
	expect(await limited.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	const forget = await deleteMe(event('/api/me/keep', 'DELETE', p));
	expect(forget.status).toBe(429);
	expect(app.singers.byId(singer.id)?.personId).toBeTruthy();
});

test('delete me removes the person, every device and past nights; tonight stays as a guest', async () => {
	const { app } = installApp();
	const { singer, p } = sungGuest(app);
	await keepPost(event('/api/me/keep', 'POST', p));
	const personId = app.singers.byId(singer.id)!.personId!;
	const lastWeek = app.singers.create('Theo', 1, T0 - 7 * 86_400_000, app.activeRoomId, personId);
	const guest = app.singers.create('Ana', 2, T0, app.activeRoomId);

	const res = await deleteMe(event('/api/me/keep', 'DELETE', p));
	expect(res.status).toBe(200);
	expect(app.db.select().from(people).all()).toEqual([]);
	expect(app.db.select().from(personDevices).all()).toEqual([]);
	expect(app.singers.byId(lastWeek.id)).toBeNull();
	expect(app.singers.byId(singer.id)?.personId).toBeNull();
	expect(app.singers.byId(guest.id)).not.toBeNull();
	expect(p.values.has(DEVICE_COOKIE)).toBe(false);
	expect(app.db.select().from(participants).where(isNotNull(participants.personId)).all()).toEqual([]);
});

test('delete me and sign out others refuse a caller who is not this kept person', async () => {
	const { app } = installApp();
	const theo = sungGuest(app, 'Theo');
	await keepPost(event('/api/me/keep', 'POST', theo.p));
	const ana = sungGuest(app, 'Ana');
	// Ana's singer cookie with Theo's device cookie, and each alone.
	const mixed = phone({
		[SESSION_COOKIE]: ana.p.values.get(SESSION_COOKIE)!,
		[DEVICE_COOKIE]: theo.p.values.get(DEVICE_COOKIE)!
	});
	const deviceOnly = phone({ [DEVICE_COOKIE]: theo.p.values.get(DEVICE_COOKIE)! });
	// D-34: without the person's own device, forget is 403 forbidden; sign out others is 401 without a session and
	// 403 with someone else's.
	for (const caller of [mixed, deviceOnly, ana.p, phone()])
		expect((await deleteMe(event('/api/me/keep', 'DELETE', caller))).status).toBe(403);
	for (const [caller, status] of [
		[mixed, 403],
		[ana.p, 403],
		[deviceOnly, 401],
		[phone(), 401]
	] as const)
		expect((await signOutOthers(event('/api/me/sessions/others', 'DELETE', caller))).status).toBe(status);
	// Kept on this phone but with no login: nothing to sign out of, so 403 too.
	expect((await signOutOthers(event('/api/me/sessions/others', 'DELETE', theo.p))).status).toBe(403);
	expect(app.db.select().from(people).all()).toHaveLength(1);
});

test('the kept-person writes refuse a request from another site', async () => {
	installApp();
	for (const [path, method] of [
		['/api/me/keep', 'POST'],
		['/api/me/keep', 'DELETE'],
		['/api/me/sessions/others', 'DELETE']
	] as const) {
		const res = await handle({
			event: event(path, method, phone(), undefined, { origin: 'http://evil.example' }),
			resolve: () => new Response('reached')
		} as never);
		expect(res.status, `${method} ${path}`).toBe(403);
	}
});
