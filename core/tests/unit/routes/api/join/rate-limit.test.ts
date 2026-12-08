// ENC-API-150 (#2257, D-33, DL-BLD-35): POST /api/join is rate-limited per source address with the log-in's own
// token bucket (`AddressBucket` from people/accounts.ts, `BUCKET_SIZE` tries, one back every `BUCKET_REFILL_MS`).
// A burst of BUCKET_SIZE + 1 from one address gets 429 rate_limited with Retry-After on the last; another address
// is unaffected.
import { test, expect, afterEach, spyOn } from 'bun:test';
import { POST } from '$routes/api/join/+server';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SingerRepository } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { AuthoritativeState } from '$lib/server/state/store';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AddressBucket, BUCKET_REFILL_MS, BUCKET_SIZE, loginGuard } from '$lib/server/people/accounts';
import { migratedDb } from '$lib/server/db/test-db';
import { read } from '$test';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const clock = { t: T0 };
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		state: new AuthoritativeState(),
		settings: new SettingsRepository(db),
		now: () => clock.t,
		publish: () => {}
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, code: room.code, clock };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	delete (globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__;
	delete process.env.ENCORE_MAX_PHONES;
});

/** A fixture build, as the probe core is: Vite's `define`, which unit tests run without. */
const fixtureBuild = () => void ((globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__ = true);

let n = 0;
function post(code: string, address: string, forwarded: Record<string, string> = {}) {
	const url = new URL('http://x/api/join');
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', host: 'x', ...forwarded },
		body: JSON.stringify({ code, opId: `rl-${++n}`, name: `Guest ${n}`, slot: 1 })
	});
	const cookies = { get: () => undefined, set: () => {}, delete: () => {} };
	return POST({ request, cookies, url, getClientAddress: () => address } as never);
}

test(`a burst of ${BUCKET_SIZE + 1} joins from one address: the last is 429 rate_limited with Retry-After`, async () => {
	const { code } = installApp();
	for (let i = 0; i < BUCKET_SIZE; i++) expect((await post(code, '10.0.0.7')).status).toBe(200);
	const limited = await post(code, '10.0.0.7');
	expect(limited.status).toBe(429);
	expect(await limited.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	const retryAfter = Number(limited.headers.get('retry-after'));
	expect(retryAfter).toBeGreaterThanOrEqual(1);
	expect(retryAfter).toBeLessThanOrEqual(Math.ceil(BUCKET_REFILL_MS / 1000));
});

test('the same burst leaves a second address unaffected: its first join succeeds', async () => {
	const { code } = installApp();
	for (let i = 0; i <= BUCKET_SIZE; i++) await post(code, '10.0.0.7');
	expect((await post(code, '10.0.0.7')).status).toBe(429);
	expect((await post(code, '10.0.0.8')).status).toBe(200);
});

test('a try comes back after the refill, and a join burst spends no log-in tries', async () => {
	const { app, code, clock } = installApp();
	for (let i = 0; i < BUCKET_SIZE; i++) await post(code, '10.0.0.9');
	expect((await post(code, '10.0.0.9')).status).toBe(429);
	clock.t += BUCKET_REFILL_MS;
	expect((await post(code, '10.0.0.9')).status).toBe(200);
	// Its own bucket: the log-in guard still has every try for this address.
	expect(loginGuard(app as never).take('10.0.0.9', clock.t)).toBe(true);
});

test('a release build limits loopback too: a same-box proxy that drops X-Forwarded-For opens no door', async () => {
	const { code } = installApp();
	process.env.ENCORE_MAX_PHONES = '0';
	for (let i = 0; i < BUCKET_SIZE; i++) expect((await post(code, '127.0.0.1')).status).toBe(200);
	expect((await post(code, '127.0.0.1')).status).toBe(429);
});

test('a peer on this machine (loopback, in any spelling) is not limited; a LAN or Docker-mapped address is', async () => {
	fixtureBuild();
	const { code } = installApp();
	// More phones than the default cap of 20 join here, which is not what this test is about.
	process.env.ENCORE_MAX_PHONES = '0';
	for (const local of ['127.0.0.1', '::1', '::ffff:127.0.0.1'])
		for (let i = 0; i <= BUCKET_SIZE; i++) expect((await post(code, local)).status, local).toBe(200);
	// Through Docker's port mapping a phone arrives from the bridge, never loopback.
	for (let i = 0; i < BUCKET_SIZE; i++) await post(code, '172.17.0.1');
	expect((await post(code, '172.17.0.1')).status).toBe(429);
});

test('loopback carrying X-Forwarded-For or Forwarded is a proxy on this machine: limited, with one warning', async () => {
	fixtureBuild();
	process.env.ENCORE_MAX_PHONES = '0';
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const headers: Record<string, string>[] = [
			{ 'x-forwarded-for': '192.168.1.20' },
			{ forwarded: 'for=192.168.1.20' }
		];
		for (const header of headers) {
			const { code } = installApp();
			for (let i = 0; i < BUCKET_SIZE; i++) expect((await post(code, '127.0.0.1', header)).status).toBe(200);
			expect((await post(code, '127.0.0.1', header)).status).toBe(429);
			// Without a forwarding header, loopback is this machine again: not limited.
			expect((await post(code, '127.0.0.1')).status).toBe(200);
		}
		// One warning per core (two cores here), not one per join.
		expect(warn).toHaveBeenCalledTimes(2);
		expect(String(warn.mock.calls[0]?.[0])).toContain('ADDRESS_HEADER');
	} finally {
		warn.mockRestore();
	}
});

test("the bucket is accounts.ts's AddressBucket, reused, not a second limiter", () => {
	const src = read('src/lib/server/singers/join-request.ts');
	expect(src).toContain("import { AddressBucket } from '../people/accounts';");
	expect(src).toContain('new AddressBucket()');
	expect(read('src/routes/api/join/+server.ts')).toContain('joinRateLimit(app, getClientAddress(), request)');
	// The log-in guard is built on the same class, so the two limiters cannot drift apart.
	expect(read('src/lib/server/people/accounts.ts')).toContain('#bucket = new AddressBucket();');
	expect(new AddressBucket().size).toBe(BUCKET_SIZE);
});
