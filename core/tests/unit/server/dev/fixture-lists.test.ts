// #3021: the fixture door's playlists and crates (G-12, G-13, G-15, C-12, C-13, G-09) answer only a fixture build's own
// loopback traffic, for a joined phone, while a room is served that doesn't hold loads; every other request falls
// through to the route, which reads the database.
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import { fixtureRead, handleFixture } from '$lib/server/dev/fixture-route';
import { fixtureListsPath } from '$lib/server/dev/fixture-lists';
import { getApp } from '$lib/server/app';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { GET as playlistsRoute } from '../../../../src/routes/api/me/playlists/+server';
import { GET as cratesRoute } from '../../../../src/routes/api/room/crates/+server';
import { routeEvent } from '../http/route-event';

const dataDirBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-lists-'));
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

const serve = async (body: { at: string; state?: string }) =>
	expect((await handleFixture(event('/api/dev/fixture', { method: 'POST', body })))?.status).toBe(200);
const joinedToken = () => {
	const app = getApp();
	return app.singers.create('Sam', 1, Date.now(), app.activeRoomId).sessionToken;
};
const dataOf = async <T>(res: Response | null) => ((await res!.json()) as { data: T }).data;
type Named = { id: string; name: string; count: number; readyCount: number };
/** The crates list as the door's read answers it: its data, a refusal, or null when it isn't the door's. */
const crateRead = (q: string, token?: string, from?: string) => {
	const r = fixtureRead(event(`/api/room/crates${q}`, { token, from }) as never, {
		kind: 'crates',
		query: new URLSearchParams(q.slice(1))
	});
	return r?.ok ? r.data : r;
};
/** The playlists list as the door's read answers it. */
const playlistsRead = (token?: string, songId: string | null = null) => {
	const r = fixtureRead(event('/api/me/playlists', { token }) as never, { kind: 'playlists', songId });
	return r?.ok ? r.data : r;
};
/** One crate as the door's read answers it. */
const oneCrate = (id: string, token?: string) => {
	const r = fixtureRead(event(`/api/room/crates/${id}`, { token }) as never, { kind: 'crate', id });
	return r?.ok ? r.data : r;
};

describe('fixture playlists and crates (#3021)', () => {
	// shortcut: "no room served yet" isn't asserted: the door's room is module state another test file may already have
	// loaded in this process, and nothing clears it. The `current &&` guard is read in fixture-route.ts.
	test("a served room's joined local phone reads the prototype's three playlists, and each one", async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		const lists = playlistsRead(token) as (Named & { preview: { id: string }[] })[];
		expect(lists.map((l) => [l.name, l.count])).toEqual([
			['Road trip', 6],
			['Shower songs', 4],
			['Maybe one day', 3]
		]);
		// Bohemian Rhapsody can't be made tonight, so Road trip has 5 of 6 ready.
		expect(lists[0]).toMatchObject({ id: 'pl-road', readyCount: 5 });
		expect(lists[0]!.preview.map((s) => s.id)).toEqual(['africa', 'dont-stop', 'wonderwall']);
		// G-15: the list that holds the song says which item it is.
		const valerie = playlistsRead(token, 'valerie') as (Named & { containsItemId?: string })[];
		expect(await handleFixture(event('/api/me/playlists', { token }))).toBeNull();
		expect(valerie.map((l) => l.containsItemId)).toEqual([undefined, 'pl-shower-1', undefined]);
		const one = await dataOf<{ items: { songId: string; state: string }[] }>(
			await handleFixture(event('/api/me/playlists/pl-road', { token }))
		);
		expect(one.items.at(-1)).toMatchObject({ songId: 'bohemian', state: 'cant' });
		expect((await handleFixture(event('/api/me/playlists/nope', { token })))?.status).toBe(404);
		expect((await handleFixture(event('/api/me/playlists/%E0', { token })))?.status).toBe(404);
	});

	test('`playlist-empty` (G-13 empty): the new "Go-tos" heads the lists with no songs, the others as before', async () => {
		on();
		await serve({ at: 'theo', state: 'playlist-empty' });
		const token = joinedToken();
		const lists = playlistsRead(token) as (Named & { updatedAt: string })[];
		expect(lists.map((l) => [l.id, l.name, l.count])).toEqual([
			['pl-new', 'Go-tos', 0],
			['pl-road', 'Road trip', 6],
			['pl-shower', 'Shower songs', 4],
			['pl-maybe', 'Maybe one day', 3]
		]);
		const one = await dataOf<Named & { items: unknown[]; updatedAt: string }>(
			await handleFixture(event('/api/me/playlists/pl-new', { token }))
		);
		expect(one).toMatchObject({ name: 'Go-tos', count: 0, readyCount: 0, items: [] });
		// Changed last: newer than Road trip, the newest of the three.
		expect(Date.parse(one.updatedAt)).toBeGreaterThan(Date.parse(lists[1]!.updatedAt));
		// Without the state there's no such list.
		await serve({ at: 'theo' });
		expect((await handleFixture(event('/api/me/playlists/pl-new', { token })))?.status).toBe(404);
	});

	test('`first-time` (G-12-AT-01, #4961): a first-time guest has no playlists', async () => {
		on();
		await serve({ at: 'theo', state: 'first-time' });
		const token = joinedToken();
		expect(playlistsRead(token)).toEqual([]);
		expect((await handleFixture(event('/api/me/playlists/pl-road', { token })))?.status).toBe(404);
	});

	test("a served room's crates are the host's four, none featured", async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		const peak = crateRead('?all=1', token) as (Named & { featured: boolean })[];
		expect(peak.map((c) => [c.name, c.count, c.featured])).toEqual([
			['Belters', 7, false],
			['Duets', 8, false],
			['Warm-up', 7, false],
			['Last call', 6, false]
		]);
		await serve({ at: 'late' });
		const late = crateRead('', token) as Named[];
		// Late: Livin' on a Prayer failed earlier, so Belters has 6 of 7 it can make.
		expect(late.map((c) => [c.id, c.readyCount])).toEqual([
			['belters', 6],
			['duets', 8],
			['warmup', 7],
			['lastcall', 6]
		]);
		const duets = oneCrate('duets', token) as { songs: { id: string; duet: boolean }[] };
		expect(duets.songs[0]).toMatchObject({ id: 'shallow', duet: true });
		expect(oneCrate('nope', token)).toEqual({ ok: false, status: 404, code: 'not_found' });
		expect(await handleFixture(event('/api/room/crates/duets', { token }))).toBeNull();
		expect(crateRead('?for=other', token)).toEqual({ ok: false, status: 400, code: 'bad_request' });
	});

	test('the crates list is a read (#5577): the door leaves it to the route, and the read answers or passes', async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		expect(await handleFixture(event('/api/room/crates', { token }))).toBeNull();
		expect(crateRead('', token)).not.toBeNull();
		delete process.env.ENCORE_FIXTURES;
		expect(crateRead('', token)).toBeNull();
		on();
		expect(crateRead('', token, '192.168.1.20')).toBeNull();
		expect(crateRead('')).toBeNull();
		// S-04: a room that holds loads leaves it to the page's own hold.
		await serve({ at: 'theo', state: 'loading' });
		expect(crateRead('', token)).toBeNull();
		await serve({ at: 'theo' });
	});

	test("Discover's shelves are a read too (#5577): the prototype's, and a phase that isn't one is the route's 400", async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		const shelves = (phase: string | null, t?: string) =>
			fixtureRead(event('/api/room/shelves', { token: t }) as never, { kind: 'shelves', phase });
		const peak = shelves('peak', token);
		expect(peak?.ok && (peak.data as { title: string }[])[0]?.title).toBe('Belters');
		expect(shelves('noon', token)).toEqual({ ok: false, status: 400, code: 'bad_request' });
		expect(shelves(null)).toBeNull();
		expect(await handleFixture(event('/api/room/shelves', { token }))).toBeNull();
	});

	test("See all's page is a read too (#5577): the prototype's list, 404 for a shelf without one, 400 for a bad f", async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		const page = (id: string, f: string | null = null, t: string | undefined = token) =>
			fixtureRead(event(`/api/room/shelves/${id}`, { token: t }) as never, { kind: 'shelf', id, cursor: null, f });
		expect(page('room-loves')?.ok).toBe(true);
		expect(page('nope')).toEqual({ ok: false, status: 404, code: 'not_found' });
		expect(page('room-loves', 'other')).toEqual({ ok: false, status: 400, code: 'bad_request' });
		// An id the door's path never matched goes to the route.
		expect(page('n0pe')).toBeNull();
		expect(page('room-loves', null, '')).toBeNull();
		expect(await handleFixture(event('/api/room/shelves/room-loves', { token }))).toBeNull();
		// #2881: The room loves' head is a read too.
		const history = (t?: string) => fixtureRead(event('/api/room/history', { token: t }) as never, { kind: 'history' });
		expect(history(token)?.ok).toBe(true);
		expect(history()).toBeNull();
		expect(await handleFixture(event('/api/room/history', { token }))).toBeNull();
	});

	test("Surprise me is a read too (#5577): the prototype's pick, its seed rule, and surprise-empty's none", async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		const pick = (seed: string | null, t: string | undefined = token) =>
			fixtureRead(event('/api/room/surprise', { token: t }) as never, { kind: 'surprise', not: null, seed });
		expect(pick('no such')).toEqual({ ok: false, status: 400, code: 'bad_request' });
		expect(pick('42')?.ok).toBe(true);
		// G-11 §6 (#4961): a seed may name the song.
		expect(pick('valerie')?.ok).toBe(true);
		expect(pick(null, '')).toBeNull();
		expect(await handleFixture(event('/api/room/surprise', { token }))).toBeNull();
		// G-11-AT-07 `surprise-empty`: too few qualify.
		await serve({ at: 'arrive', state: 'surprise-empty' });
		expect(pick(null)).toEqual({ ok: true, data: { song: null } });
		await serve({ at: 'theo' });
	});

	test('every other request falls through to the route: fixtures off, not local, not joined, held, a write', async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		for (const path of ['/api/me/playlists', '/api/room/crates']) {
			delete process.env.ENCORE_FIXTURES;
			expect(await handleFixture(event(path, { token }))).toBeNull();
			on();
			for (const from of ['192.168.1.20', '::ffff:10.0.0.5'])
				expect(await handleFixture(event(path, { token, from }))).toBeNull();
			expect(await handleFixture(event(path))).toBeNull();
			expect(await handleFixture(event(path, { token, method: 'POST', body: { name: 'x' } }))).toBeNull();
		}
		expect(await handleFixture(event('/api/me/playlists/pl-road', { token, method: 'DELETE' }))).toBeNull();
		expect(fixtureListsPath('/api/me/playlists/pl-road/items')).toBeNull();
		expect(fixtureListsPath('/api/room/crates/belters/items')).toBeNull();
		expect(fixtureListsPath('/api/room/crates/suggestions')).toBeNull();
		// S-04: a room that holds loads leaves its lists to the route's own hold.
		await serve({ at: 'theo', state: 'loading' });
		expect(await handleFixture(event('/api/me/playlists', { token }))).toBeNull();
		await serve({ at: 'theo' });
	});

	test("the library's reads (search) fall through the same way (#3020, #3105)", async () => {
		on();
		await serve({ at: 'theo' });
		const token = joinedToken();
		const paths = ['/api/songs/search?q=a'];
		for (const path of paths) {
			expect(await handleFixture(event(path, { token }))).not.toBeNull();
			delete process.env.ENCORE_FIXTURES;
			expect(await handleFixture(event(path, { token }))).toBeNull();
			on();
			expect(await handleFixture(event(path, { token, from: '192.168.1.20' }))).toBeNull();
			expect(await handleFixture(event(path))).toBeNull();
			expect(await handleFixture(event(path, { token, method: 'POST', body: {} }))).toBeNull();
		}
		await serve({ at: 'theo', state: 'loading' });
		for (const path of paths) expect(await handleFixture(event(path, { token }))).toBeNull();
		await serve({ at: 'theo' });
	});

	test('a normal request still reads the database: the routes answer this phone its own (no) lists', async () => {
		on();
		const token = joinedToken();
		// Not local: the door passes it on, and each route reads the database, which holds no list.
		const p = event('/api/me/playlists', { token, from: '192.168.1.20' });
		expect(await handleFixture(p)).toBeNull();
		const lists = await playlistsRoute(p as Parameters<typeof playlistsRoute>[0]);
		expect(lists.status).toBe(200);
		expect(await dataOf(lists)).toEqual([]);
		const c = event('/api/room/crates', { token, from: '192.168.1.20' });
		expect(await handleFixture(c)).toBeNull();
		const crates = await cratesRoute(c as Parameters<typeof cratesRoute>[0]);
		expect(crates.status).toBe(200);
		expect(await dataOf(crates)).toEqual([]);
	});
});
