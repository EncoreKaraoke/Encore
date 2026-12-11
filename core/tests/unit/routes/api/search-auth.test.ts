// #3811: GET /api/search asks every online source and writes their hits to the catalog, so it needs a joined singer,
// an admin, or (a fixture build only) a caller on this machine. A cross-site GET with no cookie reaches neither.
import { test, expect, afterEach } from 'bun:test';
import { GET as search } from '$routes/api/search/+server';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { ADMIN_COOKIE } from '$lib/server/host-key';
import type { SearchResult } from '$lib/server/media/resolver';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const fixtures = process.env.ENCORE_FIXTURES;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	delete (globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__;
	if (fixtures === undefined) delete process.env.ENCORE_FIXTURES;
	else process.env.ENCORE_FIXTURES = fixtures;
});

function installApp() {
	const asked: string[] = [];
	const persisted: string[] = [];
	const resolver = (kind: string) => ({
		kind,
		search: async (q: string): Promise<SearchResult[]> => {
			asked.push(`${kind}:${q}`);
			return [{ source: 'youtube', sourceRef: `${kind}-${q}`, title: `hit ${q}`, artist: 'a', durationSec: 200 }];
		}
	});
	const app = {
		activeRoomId: 'room',
		nights: { closedAt: () => null },
		mediaById: new Map(),
		pendingDeletes: new Set(),
		youtube: resolver('youtube'),
		ytmusic: resolver('ytmusic'),
		localLibrary: undefined,
		spotify: undefined,
		media: { upsert: (m: { id: string }) => void persisted.push(m.id) },
		workerHub: { makeSecPerAudioSec: () => null },
		singers: { bySessionToken: (t?: string) => (t === 'maya' ? { id: 'maya', roomId: 'room' } : null) },
		hostKey: { isHost: (t?: string) => t === 'key-session' },
		people: { byDevice: () => null },
		state: { entries: [] },
		now: () => 1_700_000_000_000
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { asked, persisted };
}

function get(q: string, { host = '192.168.1.20:3000', from = '192.168.1.50', session = '', admin = '' } = {}) {
	const url = new URL(`http://${host}/api/search?q=${encodeURIComponent(q)}&source=all`);
	const jar: Record<string, string> = { [SESSION_COOKIE]: session, [ADMIN_COOKIE]: admin };
	return routeEvent({
		url,
		request: new Request(url, { headers: { host } }),
		cookies: { get: (n: string) => jar[n] || undefined },
		getClientAddress: () => from,
		route: { id: '/api/search' }
	}) as never;
}

test('no session: 401 before any online source is asked or any row is written', async () => {
	const { asked, persisted } = installApp();
	const res = await search(get('never gonna give you up'));
	expect(res.status).toBe(401);
	expect(asked).toEqual([]);
	expect(persisted).toEqual([]);
});

test('this machine passes only in a fixture build with fixtures on, and only by its own name', async () => {
	const { asked } = installApp();
	const local = { host: '127.0.0.1:3000', from: '127.0.0.1' };
	delete process.env.ENCORE_FIXTURES;
	(globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__ = true;
	expect((await search(get('caroline', local))).status).toBe(401);
	process.env.ENCORE_FIXTURES = '1';
	// A release build: the env alone opens nothing, as a same-box proxy would make every phone loopback.
	delete (globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__;
	expect((await search(get('caroline', local))).status).toBe(401);
	(globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__ = true;
	expect((await search(get('caroline', { host: '192.168.1.20:3000', from: '192.168.1.50' }))).status).toBe(401);
	expect((await search(get('caroline', { host: 'evil.example:3000', from: '127.0.0.1' }))).status).toBe(401);
	expect(asked).toEqual([]);
	expect((await search(get('caroline', local))).status).toBe(200);
});

test('#4534 the bucket spares this machine only in a fixture build: a release build with the env still gets 429', async () => {
	const local = { host: '127.0.0.1:3000', from: '127.0.0.1', session: 'maya' };
	const twentyOne = async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 21; i++) statuses.push((await search(get(`song ${i}`, local))).status);
		return statuses;
	};
	process.env.ENCORE_FIXTURES = '1';
	installApp();
	delete (globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__;
	expect(await twentyOne()).toEqual([...Array<number>(20).fill(200), 429]);
	installApp();
	(globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__ = true;
	expect(await twentyOne()).toEqual(Array<number>(21).fill(200));
});

test('a joined singer searches; a query over 100 characters is 400', async () => {
	const { asked } = installApp();
	expect((await search(get('caroline', { session: 'maya' }))).status).toBe(200);
	expect(asked).toEqual(['youtube:caroline', 'ytmusic:caroline']);
	expect((await search(get('x'.repeat(101), { session: 'maya' }))).status).toBe(400);
});

test('an admin session searches; a stale admin cookie is 401', async () => {
	const { asked } = installApp();
	expect((await search(get('caroline', { admin: 'key-session' }))).status).toBe(200);
	expect(asked).toEqual(['youtube:caroline', 'ytmusic:caroline']);
	expect((await search(get('caroline', { admin: 'expired' }))).status).toBe(401);
});
