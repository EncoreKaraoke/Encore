// #2960: the fixture door's kept nights and tonight (G-33, G-34) answer only a fixture build's own loopback traffic, for a joined
// phone, while a room is served; every other request falls through to the route, which reads the database.
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import { currentFixture, handleFixture } from '$lib/server/dev/fixture-route';
import { fixtureNightsPath } from '$lib/server/dev/fixture-nights';
import type { TonightRecap } from '$lib/contract/nights';
import { getApp } from '$lib/server/app';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { GET as nightsRoute } from '../../../../src/routes/api/me/nights/+server';
import { routeEvent } from '../http/route-event';

const dataDirBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-nights-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();
afterAll(() => {
	if (dataDirBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = dataDirBefore;
	rmSync(dataDir, { recursive: true, force: true });
});
const env = process.env.ENCORE_FIXTURES;
afterEach(() => {
	if (env === undefined) delete process.env.ENCORE_FIXTURES;
	else process.env.ENCORE_FIXTURES = env;
});
const on = () => (process.env.ENCORE_FIXTURES = '1');

function event(path: string, opts: { method?: string; body?: unknown; from?: string; token?: string } = {}) {
	const url = new URL(`http://127.0.0.1:5173${path}`);
	const request = new Request(url, {
		method: opts.method ?? 'GET',
		headers: { 'content-type': 'application/json' },
		...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) })
	});
	const jar = new Map<string, string>(opts.token ? [[SESSION_COOKIE, opts.token]] : []);
	return routeEvent({
		url,
		request,
		params: {},
		getClientAddress: () => opts.from ?? '127.0.0.1',
		cookies: { get: (n: string) => jar.get(n), set: (n: string, v: string) => void jar.set(n, v) },
		locals: {}
	}) as unknown as RequestEvent;
}

const joinedToken = () => {
	const app = getApp();
	return app.singers.create('Sam', 1, Date.now(), app.activeRoomId).sessionToken;
};
const nightsOf = async (res: Response | null) => ((await res!.json()) as { data: { nights: { id: string }[] } }).data;

describe('fixture nights (#2960)', () => {
	// shortcut: "no room served yet" isn't asserted: the door's room is module state another test file may already have
	// loaded in this process, and nothing clears it. The `current &&` guard is read in fixture-route.ts.
	test("a served room's joined local phone reads the prototype's three nights, and each one", async () => {
		on();
		expect((await handleFixture(event('/api/dev/fixture', { method: 'POST', body: { at: 'theo' } })))?.status).toBe(
			200
		);
		const token = joinedToken();
		const list = await handleFixture(event('/api/me/nights', { token }));
		expect(list?.status).toBe(200);
		const data = await nightsOf(list);
		expect(data.nights.map((n) => n.id)).toEqual(['n-oct', 'n-sep', 'n-aug']);
		expect(data).toMatchObject({ keep: true, count: 3 });
		const one = await handleFixture(event('/api/me/nights/n-oct', { token }));
		expect(await one?.json()).toMatchObject({ ok: true, data: { id: 'n-oct', date: 'Sat 14 Nov', cheers: 42 } });
		expect((await handleFixture(event('/api/me/nights/nope', { token })))?.status).toBe(404);
		expect((await handleFixture(event('/api/me/nights/%E0', { token })))?.status).toBe(404);
	});

	test('`no-nights` (G-33 No nights): the history is deleted with the switch still on, so the list is empty', async () => {
		on();
		const body = { at: 'arrive', state: 'joined,no-nights' };
		expect((await handleFixture(event('/api/dev/fixture', { method: 'POST', body })))?.status).toBe(200);
		const data = await nightsOf(await handleFixture(event('/api/me/nights', { token: joinedToken() })));
		expect(data as unknown).toEqual({ keep: true, count: 0, nights: [] });
	});

	test("tonight is the served room's own recap and me's songs, oldest first, as the moment made them", async () => {
		on();
		const token = joinedToken();
		const tonightAt = async (at: string) => {
			await handleFixture(event('/api/dev/fixture', { method: 'POST', body: { at } }));
			const res = await handleFixture(event('/api/me/nights/tonight', { token }));
			expect(res?.status).toBe(200);
			return ((await res!.json()) as { data: TonightRecap }).data;
		};
		const served = () => currentFixture()!.snapshot;
		const theo = await tonightAt('theo');
		expect(theo).toEqual({ room: served().recap, mine: [] });
		const finale = await tonightAt('finale');
		expect(finale.room).toEqual(served().recap);
		expect(finale.mine.length).toBeGreaterThan(0);
		expect(finale.mine).toEqual([...served().me!.tonight].reverse());
	});

	test('every other request falls through to the route: fixtures off, not local, not joined, a write, keep', async () => {
		const token = joinedToken();
		delete process.env.ENCORE_FIXTURES;
		expect(await handleFixture(event('/api/me/nights', { token }))).toBeNull();
		on();
		for (const from of ['192.168.1.20', '::ffff:10.0.0.5'])
			expect(await handleFixture(event('/api/me/nights', { token, from }))).toBeNull();
		expect(await handleFixture(event('/api/me/nights'))).toBeNull();
		expect(await handleFixture(event('/api/me/nights', { token, method: 'DELETE' }))).toBeNull();
		expect(fixtureNightsPath('/api/me/nights/keep')).toBeNull();
		expect(await handleFixture(event('/api/me/nights/tonight', { token, from: '192.168.1.20' }))).toBeNull();
		expect(fixtureNightsPath('/api/me/nights/n-oct/x')).toBeNull();
	});

	test('a normal request still reads the database: the route answers this phone its own (no) nights', async () => {
		on();
		const token = joinedToken();
		// Not local: the door passes it on, and the route reads the database, which holds no night for this phone.
		const e = event('/api/me/nights', { token, from: '192.168.1.20' });
		expect(await handleFixture(e)).toBeNull();
		const res = await nightsRoute(e as Parameters<typeof nightsRoute>[0]);
		expect(res.status).toBe(200);
		expect(await nightsOf(res)).toMatchObject({ count: 0, nights: [] });
	});
});
