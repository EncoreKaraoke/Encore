// The admin's one-time reset code (proposal 30 v2, PR 5): host only to issue, 8 characters, 15 minutes, single use,
// an in-memory-keyed HMAC at rest, compared in constant time, under the per-address bucket, never logged.
import { test, expect, afterEach, spyOn } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { createHash } from 'node:crypto';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository } from '$lib/server/singers/repository';
import { DEVICE_COOKIE, PeopleRepository } from '$lib/server/people/repository';
import { ARGON2, BUCKET_SIZE, RESET_CODE_MS } from '$lib/server/people/accounts';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { createSigner } from '$lib/server/signed-token';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { personDevices, personLogins } from '$lib/server/db/schema';
import { POST as issuePost } from '$routes/api/admin/accounts/[personId]/reset-code/+server';
import { POST as redeemPost } from '$routes/api/account/reset/+server';
import { POST as loginPost } from '$routes/api/account/login/+server';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const KEY = 'correct-horse-battery-staple-reset';
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const OLD = 'moon river 77';
const NEW = 'new song 2026';
// #3999: the reset answers as the login does, the API envelope (AR-27), and a wrong name or code is login's one answer.
const REFUSED = { ok: false, code: 'bad_login', retryable: false };

async function installApp() {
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
		signer: createSigner(),
		hostKey: new HostKey(new KeySessions(db), KEY),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		publish: () => {},
		outbox: quietOutbox(),
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const { person } = app.people.create('Theo', 1, T0);
	app.people.setLogin(person.id, 'theo', await Bun.password.hash(OLD, ARGON2), T0);
	const host = jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });
	return { app, person, host };
}
type App = Awaited<ReturnType<typeof installApp>>['app'];

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		values,
		get: (n: string) => values.get(n),
		set: (n: string, v: string) => void values.set(n, v),
		delete: (n: string) => void values.delete(n)
	};
}

function event(path: string, cookies: ReturnType<typeof jar>, body: unknown, address = '192.168.1.50') {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method: 'POST',
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	// D-03: the person is the path's `[personId]` now; the tests still name it in the body they pass here.
	const params = { personId: (body as { personId?: string } | null)?.personId ?? '' };
	return routeEvent({ request, url, cookies, params, route: { id: path }, getClientAddress: () => address }) as never;
}

async function issue(host: ReturnType<typeof jar>, personId: string): Promise<string> {
	const res = await issuePost(event('/api/admin/accounts/p/reset-code', host, { personId }));
	expect(res.status).toBe(200);
	return ((await res.json()) as { data: { code: string } }).data.code;
}

const redeem = (body: unknown, phone = jar(), address?: string) =>
	redeemPost(event('/api/account/reset', phone, body, address));
const row = (app: App) => app.db.select().from(personLogins).all()[0]!;

test('only an admin can issue a code (401 otherwise), and only for a person with a saved account', async () => {
	const { app, person, host } = await installApp();
	const guest = jar();
	const wrong = jar({ [ADMIN_COOKIE]: 'not-a-host-session-token-at-all-0000000000' });
	for (const cookies of [guest, wrong]) {
		const res = await issuePost(event('/api/admin/accounts/p/reset-code', cookies, { personId: person.id }));
		expect(res.status).toBe(401);
	}
	expect(row(app).resetCodeHash).toBeNull();
	expect((await issuePost(event('/api/admin/accounts/p/reset-code', host, { personId: 'nobody' }))).status).toBe(404);
	const noLogin = app.people.create('Maya', 2, T0).person;
	expect((await issuePost(event('/api/admin/accounts/p/reset-code', host, { personId: noLogin.id }))).status).toBe(409);
});

test('the code is 8 unambiguous characters, kept only as a keyed HMAC, valid 15 minutes, and not cached', async () => {
	const { app, person, host } = await installApp();
	const res = await issuePost(event('/api/admin/accounts/p/reset-code', host, { personId: person.id }));
	expect(res.headers.get('cache-control')).toBe('no-store');
	// D-46: ApiOk<{ code, expiresAt }>, the time as ISO.
	const { code, expiresAt: at } = ((await res.json()) as { data: { code: string; expiresAt: string } }).data;
	const expiresAt = Date.parse(at);
	expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
	expect(expiresAt).toBe(T0 + RESET_CODE_MS);
	// Not a plain SHA-256, which a copy of the database could brute-force over 31^8 in minutes.
	expect(row(app).resetCodeHash).toMatch(/^[0-9a-f]{64}$/);
	expect(row(app).resetCodeHash).not.toBe(createHash('sha256').update(code).digest('hex'));
	expect(JSON.stringify(row(app))).not.toContain(code);
});

test('the HMAC key lives only in this process: after a restart a live code no longer works', async () => {
	const { app, person, host } = await installApp();
	const code = await issue(host, person.id);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = { ...app, now: () => app.clock };
	expect((await redeem({ username: 'theo', code, password: NEW })).status).toBe(401);
});

test('a good code sets the password, signs out every phone, keeps this one, and works once', async () => {
	const { app, person, host } = await installApp();
	app.people.addDevice(person.id, T0);
	app.people.addDevice(person.id, T0);
	const code = await issue(host, person.id);
	const phone = jar();
	const res = await redeem({ username: 'Theo', code: code.toLowerCase(), password: NEW }, phone);
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: { person: { name: 'Theo', slot: 1 } } });
	const devices = app.db.select().from(personDevices).all();
	expect(devices).toHaveLength(1);
	expect(phone.values.get(DEVICE_COOKIE)).toBeTruthy();
	expect(row(app)).toMatchObject({ resetCodeHash: null, resetExpiresAt: null, failedCount: 0 });
	// The new password logs in, the old one doesn't, and the same code is spent.
	const login = (password: string, address: string) =>
		loginPost(event('/api/account/login', jar(), { username: 'theo', password }, address));
	expect((await login(NEW, '10.0.0.1')).status).toBe(200);
	expect((await login(OLD, '10.0.0.2')).status).toBe(401);
	expect((await redeem({ username: 'theo', code, password: 'another one 99' }, jar(), '10.0.0.3')).status).toBe(401);
});

test('a code expires after 15 minutes', async () => {
	const { app, person, host } = await installApp();
	const code = await issue(host, person.id);
	app.clock = T0 + RESET_CODE_MS;
	const res = await redeem({ username: 'theo', code, password: NEW });
	expect(res.status).toBe(401);
	expect(await res.json()).toEqual(REFUSED);
});

test('a new code replaces the old one', async () => {
	const { app, person, host } = await installApp();
	const first = await issue(host, person.id);
	const second = await issue(host, person.id);
	expect((await redeem({ username: 'theo', code: first, password: NEW }, jar(), '10.1.0.1')).status).toBe(401);
	expect((await redeem({ username: 'theo', code: second, password: NEW }, jar(), '10.1.0.2')).status).toBe(200);
	expect(row(app).resetCodeHash).toBeNull();
});

test('no enumeration (G-04-AT-09): an unknown username, no code, and a wrong code are byte-identical', async () => {
	const { person, host } = await installApp();
	const none = await redeem({ username: 'theo', code: 'ABCDEFGH', password: NEW }, jar(), '10.2.0.1');
	await issue(host, person.id);
	const wrong = await redeem({ username: 'theo', code: 'ABCDEFGH', password: NEW }, jar(), '10.2.0.2');
	const unknown = await redeem({ username: 'ghost', code: 'ABCDEFGH', password: NEW }, jar(), '10.2.0.3');
	const bodies: string[] = [];
	for (const res of [none, wrong, unknown]) {
		expect(res.status).toBe(401);
		bodies.push(await res.text());
	}
	expect(JSON.parse(bodies[0])).toEqual(REFUSED);
	expect(new Set(bodies).size).toBe(1);
});

test('wrong codes strike the same lock as a login, and a new code lifts it', async () => {
	const { app, person, host } = await installApp();
	await issue(host, person.id);
	for (let i = 0; i < 5; i++) {
		await redeem({ username: 'theo', code: `WRONG${i}XX`, password: NEW }, jar(), `10.3.0.${i}`);
	}
	expect(row(app).lockedUntil).not.toBeNull();
	const fresh = await issue(host, person.id);
	expect(row(app)).toMatchObject({ failedCount: 0, lockedUntil: null });
	expect((await redeem({ username: 'theo', code: fresh, password: NEW }, jar(), '10.3.1.2')).status).toBe(200);
});

test('failed logins after the code is issued cannot block recovery: the right code passes the lock', async () => {
	const { app, person, host } = await installApp();
	const code = await issue(host, person.id);
	for (let i = 0; i < 5; i++) {
		await loginPost(
			event('/api/account/login', jar(), { username: 'theo', password: `nope ${i} nope` }, `10.5.0.${i}`)
		);
	}
	expect(row(app).lockedUntil).not.toBeNull();
	// A wrong code while locked is still refused and doesn't stretch the lock.
	const until = row(app).lockedUntil;
	expect((await redeem({ username: 'theo', code: 'ABCDEFGH', password: NEW }, jar(), '10.5.1.1')).status).toBe(401);
	expect(row(app).lockedUntil).toBe(until);
	expect((await redeem({ username: 'theo', code, password: NEW }, jar(), '10.5.1.2')).status).toBe(200);
	expect(row(app)).toMatchObject({ resetCodeHash: null, failedCount: 0, lockedUntil: null });
});

test('raced: of 2, or of 10 (5 right, 5 wrong), parallel redeems of one code exactly one wins', async () => {
	for (const [right, wrong] of [
		[2, 0],
		[5, 5]
	] as const) {
		const { app, person, host } = await installApp();
		const code = await issue(host, person.id);
		const tries = [
			...Array.from({ length: right }, (_, i) => ({ code, password: `winner ${i} song` })),
			...Array.from({ length: wrong }, (_, i) => ({ code: `WRONG${i}XX`, password: `loser ${i} song` }))
		];
		const results = await Promise.all(
			tries.map((t, i) => redeem({ username: 'theo', ...t }, jar(), `10.6.${right}.${i}`))
		);
		const won = results.flatMap((r, i) => (r.status === 200 ? [tries[i]!] : []));
		expect(won).toHaveLength(1);
		expect(results.filter((r) => r.status !== 200).every((r) => r.status === 401)).toBe(true);
		expect(await Bun.password.verify(won[0]!.password, row(app).passwordHash)).toBe(true);
	}
});

test('rate limit: the same per-address bucket as logins', async () => {
	await installApp();
	for (let i = 0; i < BUCKET_SIZE; i++) {
		expect((await redeem({ username: `u${i}xx`, code: 'ABCDEFGH', password: NEW })).status).toBe(401);
	}
	const spent = await redeem({ username: 'theo', code: 'ABCDEFGH', password: NEW });
	expect(spent.status).toBe(429);
	expect(await spent.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	expect(Number(spent.headers.get('retry-after'))).toBeGreaterThan(0);
});

test('the new password follows the password rules, before any code is checked', async () => {
	const { app, person, host } = await installApp();
	const code = await issue(host, person.id);
	const res = await redeem({ username: 'theo', code, password: 'password123' });
	expect(res.status).toBe(400);
	// The phone says the rule in its own words (AR-35), so the answer carries none.
	expect(await res.json()).toEqual({ ok: false, code: 'bad_request', retryable: false });
	expect(row(app).resetCodeHash).not.toBeNull();
	expect(row(app).failedCount).toBe(0);
});

test('the code is compared in constant time', async () => {
	const { person, host } = await installApp();
	const crypto = await import('node:crypto');
	const compare = spyOn(crypto, 'timingSafeEqual');
	try {
		await issue(host, person.id);
		await redeem({ username: 'theo', code: 'ABCDEFGH', password: NEW }, jar(), '10.4.0.1');
		await redeem({ username: 'ghost', code: 'ABCDEFGH', password: NEW }, jar(), '10.4.0.2');
		expect(compare).toHaveBeenCalledTimes(2);
	} finally {
		compare.mockRestore();
	}
});

test('no code or password reaches the logs', async () => {
	const lines: string[] = [];
	const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) =>
		spyOn(console, k).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')))
	);
	let code: string | undefined;
	try {
		const { person, host } = await installApp();
		code = await issue(host, person.id);
		await redeem({ username: 'theo', code: 'WRONGONE', password: NEW }, jar(), '10.5.0.1');
		await redeem({ username: 'theo', code, password: NEW }, jar(), '10.5.0.2');
	} finally {
		for (const s of spies) s.mockRestore();
	}
	const all = lines.join('\n');
	expect(code).toBeTruthy();
	for (const secret of [code!, 'WRONGONE', NEW]) expect(all).not.toContain(secret);
});
