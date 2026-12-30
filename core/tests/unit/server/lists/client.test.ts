// #6104: core's client of the lists service gives the answers the in-process catalog gives, asked over the service's
// own API with its bearer token; a service that is down or refuses reads as no outside lists, never an error.
import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Media } from '$lib/contract';
import { ANSWER_MAX, ListsClient } from '$lib/server/lists/client';
import { matchAll } from '$lib/server/lists/matcher';
import { listsOf, RemoteListsService, type ListsDeps } from '$lib/server/lists/service';
import { Catalog } from '$lists/src/catalog';
import { api, MATCH_MAX } from '$lists/src/http';
import { Lookups, memoryStore, type Search } from '$lists/src/lookups';
import * as fourth from './fake-provider';

const TOKEN = 'a-long-enough-test-token-0123456789';
const PICK = { kinds: ['generated' as const], regions: [], tags: [] };

/** The service's handler on an in-memory catalog, and a fetch that reaches it as the network would (Host set). */
function service(token = TOKEN) {
	let stored: string | null = null;
	const catalog = new Catalog([fourth.provider], {
		host: {
			fetch: async () => Response.json(fourth.REPLY),
			now: Date.now,
			env: {},
			sleep: async () => {}
		},
		now: Date.now,
		on: { read: () => stored, write: (j) => void (stored = j) }
	});
	const looked: string[] = [];
	const search: Search = async (q) => {
		looked.push(q);
		return [
			{ source: 'youtube', sourceRef: 'yt-plastic', title: 'Plastic Love', artist: 'Mariya Takeuchi', durationSec: 292 }
		];
	};
	const lookups = new Lookups({ search, now: Date.now, store: memoryStore() });
	const handler = api({ catalog, lookups, token, version: 'test' });
	const calls: Request[] = [];
	const fetchFn = (async (url: URL | string, init?: RequestInit) => {
		const req = new Request(url, init);
		req.headers.set('host', new URL(req.url).host);
		calls.push(req);
		return handler(req);
	}) as typeof fetch;
	return { catalog, lookups, looked, fetchFn, calls };
}

/** The app as the remote service reads it: songs, and the `media` rows a match makes. */
function appWith(songs: Media[] = []) {
	const upserted: Media[] = [];
	const app = {
		mediaById: new Map(songs.map((m) => [m.id, m])),
		media: { upsert: (m: Media) => void upserted.push(m) },
		pendingDeletes: new Set<string>(),
		state: { entries: [] },
		workerHub: { canMake: () => true, makeSecPerAudioSec: () => null },
		jobs: { songFailed: () => false },
		playFailures: new Map(),
		bans: undefined,
		now: Date.now
	};
	return { app: app as unknown as ListsDeps, upserted };
}

test('the client answers as the catalog does: providers, on/off, lists, options, shelves, one list', async () => {
	const { catalog, fetchFn, calls } = service();
	const client = new ListsClient('http://lists:3100', { ENCORE_LISTS_TOKEN: TOKEN }, fetchFn);
	expect(await client.admin()).toEqual(catalog.admin());
	expect(await client.browse({ limit: 5 })).toEqual([]); // off until turned on
	expect(await client.setOn('fourth', true)).toBe(true);
	expect(await client.setOn('nobody', true)).toBe(false);
	expect(await client.admin()).toEqual(catalog.admin());
	expect(await client.browse({ limit: 5 })).toEqual(await catalog.browse({ limit: 5 }));
	expect(await client.options()).toEqual(catalog.options());
	expect(await client.shelves(PICK, 5)).toEqual(await catalog.shelves(PICK, 5));
	// The catalog's answer can also be a hold-off, which the client reads as down; a fresh list is the same.
	expect((await client.list('fourth:mix:1')) as unknown).toEqual(await catalog.list('fourth:mix:1'));
	expect(await client.list('fourth:nope')).toBeNull();
	// The token rides only in the header, never in a URL.
	for (const r of calls) {
		expect(r.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
		expect(r.url).not.toContain(TOKEN);
	}
});

test('no token yet, a wrong one, a dead service or a bad URL: no outside lists, and a toggle that says down', async () => {
	const dead = (async () => {
		throw new Error('ECONNREFUSED');
	}) as unknown as typeof fetch;
	const { fetchFn, calls } = service();
	const cases: [string, Record<string, string>, typeof fetch][] = [
		['no token', {}, fetchFn],
		['wrong token', { ENCORE_LISTS_TOKEN: 'x'.repeat(32) }, fetchFn],
		['down', { ENCORE_LISTS_TOKEN: TOKEN }, dead],
		['not http', { ENCORE_LISTS_TOKEN: TOKEN }, fetchFn]
	];
	for (const [why, env, f] of cases) {
		const client = new ListsClient(why === 'not http' ? 'file:///etc/passwd' : 'http://lists:3100', env, f);
		expect(await client.admin(), why).toEqual([]);
		expect(await client.browse({ limit: 5 }), why).toEqual([]);
		expect(await client.options(), why).toEqual({ kinds: [], byRegion: false, byTag: false, providers: [] });
		expect(await client.shelves(PICK, 5), why).toEqual([]);
		expect(await client.list('fourth:mix:1'), why).toBe('down');
		expect(await client.setOn('fourth', true), why).toBe('down');
	}
	// Only the wrong token reached the service; with no token or no URL nothing was sent at all.
	expect(new Set(calls.map((r) => r.headers.get('authorization')))).toEqual(new Set([`Bearer ${'x'.repeat(32)}`]));
});

test("a provider holding off (the service's 429) is its own Retry-After, else 30 s", async () => {
	const held = (after: string | null) =>
		(async () =>
			Response.json(
				{ error: { code: 'rate_limited' } },
				{ status: 429, headers: after === null ? {} : { 'retry-after': after } }
			)) as unknown as typeof fetch;
	const list = (after: string | null) =>
		new ListsClient('http://lists:3100', { ENCORE_LISTS_TOKEN: TOKEN }, held(after)).list('fourth:mix:1');
	expect(await list('7')).toEqual({ retryAfterSec: 7 });
	for (const bad of [null, '', 'soon', '-1', '1.5'])
		expect(await list(bad), String(bad)).toEqual({ retryAfterSec: 30 });
});

test("the service's last good copy comes through marked stale, and a fresh one is not", async () => {
	const { fetchFn } = service();
	const staleFetch = (async (url: URL | string, init?: RequestInit) => {
		const r = await fetchFn(url, init);
		if (!new URL(url).pathname.startsWith('/v1/lists/')) return r;
		return Response.json({ ...((await r.json()) as object), stale: true });
	}) as typeof fetch;
	const env = { ENCORE_LISTS_TOKEN: TOKEN };
	await new ListsClient('http://lists:3100', env, fetchFn).setOn('fourth', true);
	const old = await new RemoteListsService(appWith().app, new ListsClient('http://lists:3100', env, staleFetch)).detail(
		'fourth:mix:1',
		'maya'
	);
	expect(old).toMatchObject({ list: { id: 'fourth:mix:1' }, stale: true });
	const now = await new RemoteListsService(appWith().app, new ListsClient('http://lists:3100', env, fetchFn)).detail(
		'fourth:mix:1',
		'maya'
	);
	expect(now).not.toHaveProperty('stale');
});

test("the service's token file, read when it appears and again after a 401", async () => {
	const dir = mkdtempSync(join(tmpdir(), 'encore-lists-token-'));
	try {
		const file = join(dir, 'lists-token');
		const { fetchFn } = service();
		const client = new ListsClient('http://lists:3100', { ENCORE_LISTS_TOKEN_FILE: file }, fetchFn);
		expect(await client.setOn('fourth', true)).toBe('down'); // the service hasn't made it yet
		writeFileSync(file, `${'y'.repeat(32)}\n`);
		expect(await client.setOn('fourth', true)).toBe('down'); // a stale file: 401
		writeFileSync(file, `${TOKEN}\n`);
		expect(await client.setOn('fourth', true)).toBe(true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('a list over the service: pending while it looks up, then its hit made one song; the library asks nothing', async () => {
	const { fetchFn, lookups, looked } = service();
	const client = new ListsClient('http://lists:3100', { ENCORE_LISTS_TOKEN: TOKEN }, fetchFn);
	await client.setOn('fourth', true);
	const { app, upserted } = appWith();
	const lists = new RemoteListsService(app, client);
	const first = await lists.detail('fourth:mix:1', 'maya');
	if (!first || first === 'down' || 'retryAfterSec' in first) throw new Error('no detail');
	expect(first.tracks.map((t) => t.state)).toEqual(['pending']);
	expect(first.matching).toBe(true);
	await lookups.idle();
	for (let i = 0; i < 2; i++) {
		const d = await lists.detail('fourth:mix:1', 'maya');
		if (!d || d === 'down' || 'retryAfterSec' in d) throw new Error('no detail');
		expect(d.tracks[0]).toMatchObject({ state: 'matched', song: { title: 'Plastic Love' } });
		expect(d.matching).toBe(false);
	}
	// One song made, by its origin, and one lookup: the second read found the song already here.
	expect(upserted.map((m) => [m.source, m.sourceRef])).toEqual([['youtube', 'yt-plastic']]);
	expect(looked).toEqual(['Mariya Takeuchi Plastic Love']);

	const here = { ...upserted[0]!, id: 'm-here', sourceRef: 'own' };
	const mine = appWith([here]);
	const d = await new RemoteListsService(mine.app, client).detail('fourth:mix:1', 'maya');
	if (!d || d === 'down' || 'retryAfterSec' in d) throw new Error('no detail');
	expect(d.tracks[0]!.song).toMatchObject({ id: 'm-here' });
	expect(looked).toHaveLength(1);
});

test('a match answer core cannot use is no answer: the track stays pending and no song is made', async () => {
	const answers: unknown[] = [
		{ answers: [{ state: 'matched', hit: { source: 'local', sourceRef: '/etc/passwd', title: 'x', durationSec: 1 } }] },
		{ answers: [{ state: 'matched', hit: { source: 'youtube', sourceRef: 'a b', title: 'x', durationSec: 1 } }] },
		{
			answers: [
				{
					state: 'matched',
					hit: { source: 'youtube', sourceRef: 'ok', title: 'x', durationSec: 1, thumbnail: 'http://x' }
				}
			]
		},
		{ answers: [{ state: 'pending' }, { state: 'miss' }] },
		{ answers: [{ state: 'maybe' }] },
		'not json'
	];
	for (const a of answers) {
		const fetchFn = (async () =>
			typeof a === 'string' ? new Response(a, { status: 200 }) : Response.json(a)) as unknown as typeof fetch;
		const client = new ListsClient('http://lists:3100', { ENCORE_LISTS_TOKEN: TOKEN }, fetchFn);
		expect(await client.match([{ title: 'x', artist: 'y', sourceUrl: '' }]), JSON.stringify(a)).toBeNull();
	}
	const dead = new ListsClient('http://lists:3100', { ENCORE_LISTS_TOKEN: TOKEN }, (async () => {
		throw new Error('ECONNREFUSED');
	}) as unknown as typeof fetch);
	expect(await dead.match([{ title: 'x', artist: 'y', sourceUrl: '' }])).toBeNull();
	const { app, upserted } = appWith();
	const states = await matchAll(app, [], [{ title: 'x', artist: 'y', sourceUrl: '' }], async () => null);
	expect(states).toEqual([{ state: 'pending' }]);
	expect(upserted).toEqual([]);
});

test('an answer past ANSWER_MAX, declared or read, is no answer', async () => {
	const big = JSON.stringify({ list: {}, tracks: [], pad: 'x'.repeat(ANSWER_MAX) });
	const replies: (() => Response)[] = [
		() => new Response(big, { status: 200 }),
		() => new Response('[]', { status: 200, headers: { 'content-length': String(ANSWER_MAX + 1) } })
	];
	for (const reply of replies) {
		const fetchFn = (async () => reply()) as unknown as typeof fetch;
		const client = new ListsClient('http://lists:3100', { ENCORE_LISTS_TOKEN: TOKEN }, fetchFn);
		expect(await client.list('fourth:mix:1')).toBe('down');
		expect(await client.admin()).toEqual([]);
	}
});

test('a list longer than one ask is asked in parts of MATCH_MAX, in order', async () => {
	const sizes: number[] = [];
	const tracks = Array.from({ length: MATCH_MAX * 2 + 3 }, (_, i) => ({ title: `T${i}`, artist: 'A', sourceUrl: '' }));
	const { app } = appWith();
	const states = await matchAll(app, [], tracks, async (part) => {
		sizes.push(part.length);
		return part.map((t) => (Number(t.title.slice(1)) % 2 ? { state: 'miss' } : { state: 'pending' }));
	});
	expect(sizes).toEqual([MATCH_MAX, MATCH_MAX, 3]);
	expect(states.map((s) => s.state)).toEqual(tracks.map((_, i) => (i % 2 ? 'miss' : 'pending')));
});

test('listsOf asks the lists service when ENCORE_LISTS_URL is set', () => {
	const app = {} as unknown as ListsDeps;
	const remote = listsOf(app, () => [], undefined, { ENCORE_LISTS_URL: 'http://lists:3100' });
	expect(remote).toBeInstanceOf(RemoteListsService);
});
