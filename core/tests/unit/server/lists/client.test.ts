// #6104: core's client of the lists service gives the answers the in-process catalog gives, asked over the service's
// own API with its bearer token; a service that is down or refuses reads as no outside lists, never an error.
import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ListsClient } from '$lib/server/lists/client';
import { listsOf, RemoteListsService, type ListsDeps } from '$lib/server/lists/service';
import { Catalog } from '$lists/src/catalog';
import { api } from '$lists/src/http';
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
	const handler = api({ catalog, token, version: 'test' });
	const calls: Request[] = [];
	const fetchFn = (async (url: URL | string, init?: RequestInit) => {
		const req = new Request(url, init);
		req.headers.set('host', new URL(req.url).host);
		calls.push(req);
		return handler(req);
	}) as typeof fetch;
	return { catalog, fetchFn, calls };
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
	expect(await client.list('fourth:mix:1')).toEqual(await catalog.list('fourth:mix:1'));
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

test('listsOf asks the lists service when ENCORE_LISTS_URL is set', () => {
	const app = {} as unknown as ListsDeps;
	const remote = listsOf(app, () => [], undefined, { ENCORE_LISTS_URL: 'http://lists:3100' });
	expect(remote).toBeInstanceOf(RemoteListsService);
});
