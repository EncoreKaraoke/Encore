// #6104: what the lists service keeps across a restart, and what it serves while a provider can't answer. Its files
// are 0600 and written whole; the month counts survive; only a provider whose terms say `persist` reaches disk, and
// only its last good copy is served stale, for no longer than its terms allow. A list can come back matched.
import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Catalog } from '../src/catalog';
import { jsonFile, type JsonFile } from '../src/files';
import { ProviderHost, TermsCache, type HostDeps } from '../src/host';
import { api } from '../src/http';
import { Lookups, memoryStore, type Search } from '../src/lookups';
import { ProviderError, type ListProvider, type ProviderInfo, type ProviderList } from '../src/types';

const dir = mkdtempSync(join(tmpdir(), 'lists-persist-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const fresh = (name: string) => join(dir, `${n++}-${name}`);
const mode = (f: string) => statSync(f).mode & 0o777;
const onDisk = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>;

/** 2023-11-14T22:13:20Z: the next UTC month opens 1 388 800 s later. */
const T0 = 1_700_000_000_000;
const TO_DECEMBER = 1_388_800;

const info = (
	id: string,
	terms: Partial<ProviderInfo['terms']> = {},
	over: Partial<ProviderInfo> = {}
): ProviderInfo => ({
	id,
	name: id,
	hosts: ['api.fake.test'],
	capabilities: { kinds: ['chart'], byTag: false, byRegion: false, trackIds: [] },
	auth: { kind: 'none', env: [], required: false },
	limits: {},
	terms: {
		listTtlSec: 60,
		persist: false,
		images: false,
		attribution: { text: id, url: 'https://fake.test', linkEachTrack: false },
		termsUrl: 'https://fake.test/terms',
		...terms
	},
	...over
});
const KEPT = info('kept', { persist: true, staleSec: 120 });
const PLAIN = info('plain');

test('a file is written only on flush or after its delay, whole, 0600, the last value winning; a bad one reads empty', async () => {
	const f = fresh('a.json');
	const file = jsonFile(f, 10);
	expect(file.read()).toBeUndefined();
	file.flush();
	expect(existsSync(f)).toBe(false);
	file.write({ v: 1 });
	file.write({ v: 2 });
	expect(existsSync(f)).toBe(false);
	await Bun.sleep(40);
	expect(onDisk(f)).toEqual({ v: 2 });
	expect(mode(f)).toBe(0o600);
	file.write({ v: 3 });
	file.flush();
	expect(jsonFile(f).read()).toEqual({ v: 3 });

	const bad = fresh('bad.json');
	writeFileSync(bad, '{"v":');
	expect(jsonFile(bad).read()).toBeUndefined();

	// A tmp a crash left behind at a wider mode does not carry that mode into the file.
	const left = fresh('left.json');
	writeFileSync(`${left}.tmp-${process.pid}`, '', { mode: 0o644 });
	const l = jsonFile(left);
	l.write([]);
	l.flush();
	expect(mode(left)).toBe(0o600);
});

function host(budget: JsonFile | undefined, start = T0) {
	let now = start;
	let asked = 0;
	const deps: HostDeps = {
		fetch: async () => (asked++, Response.json({})),
		now: () => now,
		env: {},
		sleep: async (ms) => void (now += ms)
	};
	return { h: new ProviderHost(deps, budget), asked: () => asked };
}

const refusal = async (p: Promise<unknown>) => {
	try {
		await p;
	} catch (e) {
		if (e instanceof ProviderError) return { why: e.why, after: e.retryAfterSec };
		throw e;
	}
	return 'answered';
};

test('the month count survives a restart; spent, the provider is held off until the next UTC month', async () => {
	const f = fresh('budget.json');
	const budgeted = info('fake', {}, { limits: { perSecond: 1000, perMonth: 10 } });
	const url = 'https://api.fake.test/x';
	const file = jsonFile(f);
	const first = host(file);
	for (let i = 0; i < 5; i++) await first.h.ctx(budgeted).get(url);
	file.flush();
	expect(onDisk(f)).toEqual({ fake: { month: '2023-11', used: 5 } });
	expect(mode(f)).toBe(0o600);

	const again = host(jsonFile(f));
	for (let i = 0; i < 4; i++) await again.h.ctx(budgeted).get(url);
	expect(await refusal(again.h.ctx(budgeted).get(url))).toEqual({ why: 'rate_limited', after: TO_DECEMBER });
	expect(again.asked()).toBe(4);

	// A new month counts from nothing, whatever the file says.
	const december = host(jsonFile(f), T0 + TO_DECEMBER * 1000);
	expect(await refusal(december.h.ctx(budgeted).get(url))).toBe('answered');
});

test('a budget file that does not hold counts is read as none', async () => {
	const f = fresh('budget.json');
	writeFileSync(f, JSON.stringify({ fake: { month: '2023-11', used: -1 }, other: 'x' }));
	const budgeted = info('fake', {}, { limits: { perSecond: 1000, perMonth: 1 } });
	expect(await refusal(host(jsonFile(f)).h.ctx(budgeted).get('https://api.fake.test/x'))).toBe('answered');
});

test('only a persist provider reaches disk; after a restart its copy is fresh for its TTL, then stale for staleSec', () => {
	let now = T0;
	const f = fresh('cache.json');
	const file = jsonFile(f);
	const c = new TermsCache<string>(() => now, file);
	c.set(KEPT, 'k', 'v');
	c.set(PLAIN, 'k', 'w');
	file.flush();
	expect(Object.keys(onDisk(f))).toEqual(['kept']);
	expect(mode(f)).toBe(0o600);

	const after = new TermsCache<string>(() => now, jsonFile(f));
	expect(after.get(KEPT, 'k')).toBe('v');
	expect(after.get(PLAIN, 'k')).toBeUndefined();
	now += 60_000;
	expect(after.get(KEPT, 'k')).toBeUndefined();
	expect(after.stale(KEPT, 'k')).toBe('v');
	now += 120_000;
	expect(after.stale(KEPT, 'k')).toBeUndefined();
});

test('a provider without persist is never served stale, even with staleSec set', () => {
	let now = T0;
	const notKept = info('plain', { staleSec: 3600 });
	const c = new TermsCache<string>(() => now);
	c.set(notKept, 'k', 'v');
	now += 60_000;
	expect(c.stale(notKept, 'k')).toBeUndefined();
});

test('a save keeps the file entries of a provider not asked for yet; turning one off takes it off disk', () => {
	const f = fresh('cache.json');
	const other = info('other', { persist: true });
	const seed = jsonFile(f);
	const first = new TermsCache<string>(() => T0, seed);
	first.set(KEPT, 'k', 'v');
	first.set(other, 'k', 'o');
	seed.flush();

	const file = jsonFile(f);
	const c = new TermsCache<string>(() => T0, file);
	c.set(KEPT, 'k2', 'v2');
	file.flush();
	expect(Object.keys(onDisk(f)).sort()).toEqual(['kept', 'other']);
	c.drop('other');
	file.flush();
	expect(Object.keys(onDisk(f))).toEqual(['kept']);
	expect(new TermsCache<string>(() => T0, jsonFile(f)).get(KEPT, 'k')).toBe('v');
});

test('entries a provider whose terms no longer say persist left on disk are not taken back, and go on the next save', () => {
	const f = fresh('cache.json');
	const seed = jsonFile(f);
	new TermsCache<string>(() => T0, seed).set(info('plain', { persist: true }), 'k', 'old');
	seed.flush();
	const file = jsonFile(f);
	const c = new TermsCache<string>(() => T0, file);
	expect(c.get(PLAIN, 'k')).toBeUndefined();
	c.set(KEPT, 'k', 'v');
	file.flush();
	expect(Object.keys(onDisk(f))).toEqual(['kept']);
});

test('at start the file loses every provider removed or no longer persist, and every entry past staleSec', () => {
	const f = fresh('cache.json');
	const entry = (at: number) => ({ at, bytes: 3, value: 'v' });
	writeFileSync(
		f,
		JSON.stringify({
			kept: [
				['fresh', entry(T0)],
				['old', entry(T0 - 180_000)]
			],
			plain: [['k', entry(T0)]],
			gone: [['k', entry(T0)]],
			junk: 'x'
		})
	);
	const file = jsonFile(f);
	const c = new TermsCache<string>(() => T0, file);
	c.prune([KEPT, PLAIN]);
	file.flush();
	expect(onDisk(f)).toEqual({ kept: [['fresh', entry(T0)]] });
	expect(c.stale(KEPT, 'fresh')).toBe('v');

	// Nothing to prune: nothing is written.
	const clean = jsonFile(f);
	new TermsCache<string>(() => T0, clean).prune([KEPT, PLAIN]);
	writeFileSync(f, '"untouched"');
	clean.flush();
	expect(onDisk(f) as unknown).toBe('untouched');
});

const LIST: ProviderList = { key: 'top', kind: 'chart', title: 'Top', sourceUrl: 'https://fake.test/top' };
const TRACKS = [
	{ title: 'Song', artist: 'Band', sourceUrl: 'https://fake.test/t/1' },
	{ title: 'Other', artist: 'Band', sourceUrl: 'https://fake.test/t/2' }
];

/** A provider that answers until `fail` is set; then every call throws it. */
function provider(i: ProviderInfo) {
	const state: { fail?: ProviderError } = {};
	const p: ListProvider = {
		info: i,
		browse: async () => {
			if (state.fail) throw state.fail;
			return [LIST];
		},
		tracks: async (key) => {
			if (state.fail) throw state.fail;
			return key === 'top' ? { list: LIST, tracks: TRACKS } : null;
		}
	};
	return { p, state };
}

function catalog(providers: ListProvider[], clock: { now: number }, files?: { cache: JsonFile; budget: JsonFile }) {
	const ids = JSON.stringify(providers.map((p) => p.info.id));
	return new Catalog(providers, {
		host: {
			fetch: () => Promise.reject(new Error('no network')),
			now: () => clock.now,
			env: {},
			sleep: async () => {}
		},
		now: () => clock.now,
		on: { read: () => ids, write: () => {} },
		files
	});
}

const KEEPS = info('keeps', { persist: true, staleSec: 3600 });

test('a provider that is down gives its last good list and lists, marked stale, until staleSec runs out; then down', async () => {
	const clock = { now: T0 };
	const { p, state } = provider(KEEPS);
	const c = catalog([p], clock);
	expect(await c.list('keeps:top')).toMatchObject({ list: { id: 'keeps:top' }, tracks: TRACKS });
	expect((await c.browse({ limit: 5 })).map((r) => r.id)).toEqual(['keeps:top']);
	clock.now += 61_000;
	state.fail = new ProviderError('down');
	expect(await c.list('keeps:top')).toMatchObject({ stale: true, tracks: TRACKS });
	expect((await c.browse({ limit: 5 })).map((r) => r.id)).toEqual(['keeps:top']);
	clock.now += 3_600_000;
	expect(await c.list('keeps:top')).toBe('down');
	expect(await c.browse({ limit: 5 })).toEqual([]);
});

test('one that is holding off gives how long, and its stale copy where it has one; refused is no such list', async () => {
	const clock = { now: T0 };
	const plain = provider(info('plain'));
	const c = catalog([plain.p], clock);
	plain.state.fail = new ProviderError('rate_limited', 7);
	expect(await c.list('plain:top')).toEqual({ retryAfterSec: 7 });
	plain.state.fail = new ProviderError('rate_limited');
	expect(await c.list('plain:top')).toEqual({ retryAfterSec: 30 });
	plain.state.fail = new ProviderError('refused');
	expect(await c.list('plain:top')).toBeNull();
	plain.state.fail = new ProviderError('down');
	expect(await c.list('plain:top')).toBe('down');

	const kept = provider(KEEPS);
	const k = catalog([kept.p], clock);
	await k.list('keeps:top');
	clock.now += 61_000;
	kept.state.fail = new ProviderError('rate_limited', 7);
	expect(await k.list('keeps:top')).toMatchObject({ stale: true });
});

test('across a restart the service still has the stale copy to give; a provider without persist has none', async () => {
	const clock = { now: T0 };
	const cache = fresh('lists-cache.json');
	const budget = fresh('budget.json');
	const files = () => ({ cache: jsonFile(cache), budget: jsonFile(budget) });
	const kept = provider(KEEPS);
	const plain = provider(info('plain'));
	const before = files();
	const c = catalog([kept.p, plain.p], clock, before);
	await c.list('keeps:top');
	await c.list('plain:top');
	before.cache.flush();
	expect(mode(cache)).toBe(0o600);

	clock.now += 61_000;
	kept.state.fail = plain.state.fail = new ProviderError('down');
	// A provider this build no longer ships left entries behind: the restart drops them.
	writeFileSync(cache, JSON.stringify({ ...onDisk(cache), gone: [['k', { at: T0, bytes: 3, value: 'v' }]] }));
	const after = files();
	const restarted = catalog([kept.p, plain.p], clock, after);
	expect(await restarted.list('keeps:top')).toMatchObject({ stale: true, tracks: TRACKS });
	expect(await restarted.list('plain:top')).toBe('down');
	after.cache.flush();
	expect(Object.keys(onDisk(cache))).toEqual(['keeps']);
});

const TOKEN = 'a-long-enough-test-token-0123456789';
const search: Search = async (q) =>
	q === 'Band Song'
		? [{ source: 'youtube', sourceRef: 'yt-song', title: 'Song', artist: 'Band', durationSec: 201 }]
		: [];

function service() {
	const clock = { now: T0 };
	const kept = provider(KEEPS);
	const plain = provider(info('plain'));
	const lookups = new Lookups({ search, now: Date.now, store: memoryStore() });
	const call = api({ catalog: catalog([kept.p, plain.p], clock), lookups, token: TOKEN, version: 'test' });
	const req = (path: string, init: RequestInit = {}) =>
		call(
			new Request(`http://127.0.0.1:3100${path}`, {
				...init,
				headers: { host: '127.0.0.1:3100', authorization: `Bearer ${TOKEN}`, ...init.headers }
			})
		);
	return { req, clock, kept: kept.state, plain: plain.state, lookups };
}

test('a provider holding off is a 429 with its Retry-After; a stale copy is a 200 that says so', async () => {
	const { req, clock, kept, plain } = service();
	plain.fail = new ProviderError('rate_limited', 7.2);
	const held = await req('/v1/lists/plain:top');
	expect(held.status).toBe(429);
	expect(held.headers.get('retry-after')).toBe('8');
	expect(await held.json()).toEqual({ error: { code: 'rate_limited' } });

	expect((await (await req('/v1/lists/keeps:top')).json()) as object).not.toHaveProperty('stale');
	clock.now += 61_000;
	kept.fail = new ProviderError('down');
	const old = await req('/v1/lists/keeps:top');
	expect(old.status).toBe(200);
	expect(await old.json()).toMatchObject({ list: { id: 'keeps:top' }, stale: true });
});

test('a list matched: each track pending until its lookup is done, `matching` until none is', async () => {
	const { req, lookups } = service();
	const first = (await (await req('/v1/lists/keeps:top/matched')).json()) as Record<string, unknown>;
	expect(first.matching).toBe(true);
	expect(first.tracks).toEqual([
		{ position: 0, ...TRACKS[0], state: 'pending' },
		{ position: 1, ...TRACKS[1], state: 'pending' }
	]);
	await lookups.idle();
	const done = (await (await req('/v1/lists/keeps:top/matched')).json()) as Record<string, unknown>;
	expect(done.matching).toBe(false);
	expect(done.tracks).toEqual([
		{
			position: 0,
			...TRACKS[0],
			state: 'matched',
			hit: { source: 'youtube', sourceRef: 'yt-song', title: 'Song', artist: 'Band', durationSec: 201 }
		},
		{ position: 1, ...TRACKS[1], state: 'miss' }
	]);
	// The plain route never carries a lookup answer.
	expect((await (await req('/v1/lists/keeps:top')).json()) as object).not.toHaveProperty('matching');
	expect((await req('/v1/lists/keeps:nope/matched')).status).toBe(404);
	expect((await req('/v1/lists/keeps:top/matched', { method: 'POST' })).status).toBe(405);
	expect((await req('/v1/lists/keeps:top/matched/x')).status).toBe(404);
	const anon = await req('/v1/lists/keeps:top/matched', { headers: { authorization: '' } });
	expect(anon.status).toBe(401);
});
