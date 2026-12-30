// #6103: the outside-list routes. /api/admin/lists is the admin's only (the route walk holds every method to it) and
// takes exactly `{ id, on }`; /api/lists and /api/lists/{id} need a joined singer, check what they are sent, and
// answer a dead provider with a retryable 503 `provider_down`.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { listsOf, type ListsDeps } from '$lib/server/lists/service';
import type { ListProvider } from '$lists/src/types';
import * as admin from '$routes/api/admin/lists/+server';
import { GET as browse } from '$routes/api/lists/+server';
import { GET as detail } from '$routes/api/lists/[id]/+server';
import { GET as options } from '$routes/api/lists/options/+server';
import { GET as shelves } from '$routes/api/lists/shelves/+server';
import * as fourth from '../../server/lists/fake-provider';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const NOW = 1_700_000_000_000;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function install(status = 200, headers: Record<string, string> = {}) {
	const db = seedRows(migratedDb(), { rooms: ['room-1'] });
	const app = {
		db,
		activeRoomId: 'room-1',
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-box'),
		settings: new SettingsRepository(db),
		people: { byDevice: () => null, adminName: () => null },
		singers: { bySessionToken: (t?: string) => (t === 'maya' ? { id: 'maya', roomId: 'room-1' } : null) },
		nights: { closedAt: () => null },
		mediaById: new Map(),
		media: { upsert: () => {} },
		pendingDeletes: new Set<string>(),
		state: { entries: [] },
		workerHub: { canMake: () => true, makeSecPerAudioSec: () => null },
		jobs: { songFailed: () => false },
		playFailures: new Map(),
		ytmusic: { kind: 'ytmusic', search: async () => [] },
		now: () => NOW
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const providers: ListProvider[] = [fourth.provider];
	listsOf(app as unknown as ListsDeps, () => providers, {
		fetch: async () => (status === 200 ? Response.json(fourth.REPLY) : new Response('', { status, headers })),
		now: () => NOW,
		env: {},
		sleep: async () => {}
	});
	return { app, adminJar: { [ADMIN_COOKIE]: app.hostKey.open(NOW) } };
}

function event(
	path: string,
	jar: Record<string, string>,
	{
		method = 'GET',
		body,
		params = {},
		route = path
	}: { method?: string; body?: unknown; params?: Record<string, string>; route?: string } = {}
) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) })
	});
	return routeEvent({
		request,
		url,
		params,
		cookies: { get: (n: string) => jar[n], set() {}, delete() {} },
		getClientAddress: () => '192.168.1.50',
		route: { id: route }
	}) as never;
}
const json = async (r: Response) =>
	(await r.json()) as { ok: boolean; code?: string; retryable?: boolean; data?: unknown };
const guest = { [SESSION_COOKIE]: 'maya' };

test('admin: GET lists every provider off; PUT { id, on } switches one and answers the list', async () => {
	const { adminJar } = install();
	const got = await json(await admin.GET(event('/api/admin/lists', adminJar)));
	expect(got.data).toEqual([expect.objectContaining({ id: 'fourth', on: false, keySet: false })]);
	const put = await admin.PUT(event('/api/admin/lists', adminJar, { method: 'PUT', body: { id: 'fourth', on: true } }));
	expect(put.status).toBe(200);
	expect((await json(put)).data).toEqual([expect.objectContaining({ id: 'fourth', on: true })]);
});

test('admin: PUT takes exactly { id: string, on: boolean }; an unknown id is 404', async () => {
	const { adminJar } = install();
	const put = (body: unknown) => admin.PUT(event('/api/admin/lists', adminJar, { method: 'PUT', body }));
	for (const body of [
		{ id: 'fourth' },
		{ id: 'fourth', on: 'yes' },
		{ id: 1, on: true },
		{ id: 'fourth', on: true, key: 'x' },
		'[]'
	])
		expect([(await put(body)).status, (await json(await put(body))).code]).toEqual([400, 'bad_request']);
	expect((await put({ id: 'spotify', on: true })).status).toBe(404);
});

test('admin: a joined guest is 403 and no session is 401, on both methods', async () => {
	install();
	expect((await admin.GET(event('/api/admin/lists', guest))).status).toBe(403);
	expect(
		(await admin.PUT(event('/api/admin/lists', {}, { method: 'PUT', body: { id: 'fourth', on: true } }))).status
	).toBe(401);
});

test('browse and detail need a joined singer: no session is 401 and no provider is asked', async () => {
	install();
	expect((await browse(event('/api/lists', {}))).status).toBe(401);
	expect(
		(await detail(event('/api/lists/fourth:mix:1', {}, { params: { id: 'fourth:mix:1' }, route: '/api/lists/[id]' })))
			.status
	).toBe(401);
});

test('browse: a joined singer gets the lists of providers that are on; bad params are 400', async () => {
	const { app } = install();
	expect((await json(await browse(event('/api/lists', guest)))).data).toEqual([]);
	await listsOf(app as unknown as ListsDeps).setOn('fourth', true);
	const res = await browse(event('/api/lists?limit=5', guest));
	expect(res.headers.get('cache-control')).toBe('private, no-store');
	expect((await json(res)).data).toEqual([
		expect.objectContaining({ id: 'fourth:mix:1', attribution: expect.any(Object) })
	]);
	for (const q of ['kind=nope', 'limit=0', 'limit=51', 'limit=x', 'region=JPN', `tag=${'x'.repeat(41)}`, 'provider=A!'])
		expect((await browse(event(`/api/lists?${q}`, guest))).status).toBe(400);
});

test('options and shelves: joined only; shelves are the room setting’s picks a provider that is on answers', async () => {
	const { app } = install();
	expect((await options(event('/api/lists/options', {}))).status).toBe(401);
	expect((await shelves(event('/api/lists/shelves', {}))).status).toBe(401);
	await listsOf(app as unknown as ListsDeps).setOn('fourth', true);
	expect((await json(await options(event('/api/lists/options', guest)))).data).toMatchObject({ kinds: ['generated'] });
	// The default pick (editorial and chart) is nothing Fourth makes.
	expect((await json(await shelves(event('/api/lists/shelves', guest)))).data).toEqual([]);
	app.settings.setRoom({ listShelves: { kinds: ['generated'], regions: [], tags: [] } }, 'room-1');
	expect((await json(await shelves(event('/api/lists/shelves?limit=5', guest)))).data).toEqual([
		{ by: 'kind', value: 'generated', lists: [expect.objectContaining({ id: 'fourth:mix:1' })] }
	]);
	for (const q of ['limit=0', 'limit=21', 'limit=x'])
		expect((await shelves(event(`/api/lists/shelves?${q}`, guest))).status).toBe(400);
});

test('detail: a list is its tracks; an unknown one is 404; a provider that is down is a retryable 503', async () => {
	const ok = install();
	await listsOf(ok.app as unknown as ListsDeps).setOn('fourth', true);
	const at = (id: string) => detail(event(`/api/lists/${id}`, guest, { params: { id }, route: '/api/lists/[id]' }));
	const got = await json(await at('fourth:mix:1'));
	expect(got.data).toMatchObject({
		list: { id: 'fourth:mix:1' },
		tracks: [{ title: 'Plastic Love', state: 'pending' }]
	});
	expect((await at('fourth:mix:2')).status).toBe(404);
	expect((await at('x'.repeat(111))).status).toBe(400);
	const down = install(503);
	await listsOf(down.app as unknown as ListsDeps).setOn('fourth', true);
	const res = await at('fourth:mix:1');
	expect(res.status).toBe(503);
	expect(res.headers.get('retry-after')).toBe('30');
	expect(await json(res)).toEqual({ ok: false, code: 'provider_down', retryable: true });
});

test('detail: a provider holding off is the same 503, with its own Retry-After rather than 30 s', async () => {
	const held = install(429, { 'retry-after': '7' });
	await listsOf(held.app as unknown as ListsDeps).setOn('fourth', true);
	const res = await detail(
		event('/api/lists/fourth:mix:1', guest, { params: { id: 'fourth:mix:1' }, route: '/api/lists/[id]' })
	);
	expect(res.status).toBe(503);
	expect(res.headers.get('retry-after')).toBe('7');
	expect(await json(res)).toEqual({ ok: false, code: 'provider_down', retryable: true });
});
