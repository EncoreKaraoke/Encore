// #6103: the lists service over a real migrated database. Every provider off until an admin turns it on; one matcher
// (the library first, then one strict YouTube Music lookup kept 30 days; a miss never addable); terms the service
// holds every provider to (no art where images are excluded, attribution on every list); and a fourth provider that
// is one module and nothing else.
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migratedDb } from '$lib/server/db/test-db';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import type { SearchResult } from '$lib/server/media/resolver';
import type { HostDeps } from '$lists/src/host';
import { memoryStore } from '$lists/src/lookups';
import { libraryMatch } from '$lib/server/lists/matcher';
import { trackKey } from '$lists/src/match';
import { providersFrom } from '$lib/server/lists/registry';
import { ListsService, listsOf, type ListsDeps } from '$lib/server/lists/service';
import { LIST_KINDS as SERVICE_KINDS, ProviderError, type ListProvider } from '$lists/src/types';
import { LIST_KINDS } from '$lib/contract/lists';
import { provider as deezer } from '$lists/src/providers/deezer';
import { provider as lastfm } from '$lists/src/providers/lastfm';
import { provider as listenbrainz } from '$lists/src/providers/listenbrainz';
import * as fourth from './fake-provider';
import { DEEZER, LASTFM } from '$lists/tests/fixtures';

const T0 = 1_700_000_000_000;
const DAY = 86_400_000;

const song = (
	id: string,
	title: string,
	artist: string,
	durationSec: number,
	source: Media['source'] = 'youtube'
): Media => ({
	id,
	source,
	sourceRef: `ref-${id}`,
	title,
	artist,
	artistCanonical: artist,
	titleCanonical: title,
	durationSec,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	songProfile: EMPTY_SONG_PROFILE
});

/** Replies by host and path (Last.fm by method), as the host's fetch sees them. */
function replies(url: URL): Response {
	if (url.hostname === 'api.deezer.com' && url.pathname in DEEZER) return Response.json(DEEZER[url.pathname]);
	if (url.hostname === 'ws.audioscrobbler.com') return Response.json(LASTFM[url.searchParams.get('method') ?? '']);
	if (url.hostname === 'api.fourth.test') return Response.json(fourth.REPLY);
	return new Response('', { status: 404 });
}

function box({
	songs = [] as Media[],
	hits = (_q: string): SearchResult[] => [],
	env = {} as Record<string, string>,
	providers = [deezer, lastfm, listenbrainz] as ListProvider[],
	fetchReply = replies
} = {}) {
	let now = T0;
	const db = migratedDb();
	const asked: string[] = [];
	const looked: string[] = [];
	const upserted: string[] = [];
	const app = {
		db,
		settings: new SettingsRepository(db),
		mediaById: new Map(songs.map((m) => [m.id, m])),
		media: { upsert: (m: Media) => void upserted.push(m.id) },
		pendingDeletes: new Set<string>(),
		state: { entries: [] },
		workerHub: { canMake: () => true, makeSecPerAudioSec: () => null },
		jobs: { songFailed: () => false },
		playFailures: new Map(),
		bans: undefined,
		ytmusic: {
			kind: 'ytmusic',
			search: async (q: string) => {
				looked.push(q);
				return hits(q);
			}
		},
		now: () => now
	};
	const host: HostDeps = {
		fetch: (async (u: URL) => {
			asked.push(String(u));
			return fetchReply(u);
		}) as HostDeps['fetch'],
		now: () => now,
		env,
		sleep: async (ms) => void (now += ms)
	};
	const kept = memoryStore();
	const lists = new ListsService(app as unknown as ListsDeps, providers, host, kept);
	return { app, lists, kept: kept.rows, asked, looked, upserted, tick: (ms: number) => (now += ms) };
}

test('every provider is off on a fresh box: admin lists each with its key state, and browse asks no one', async () => {
	const { lists, asked } = box();
	expect(lists.admin()).toEqual([
		{
			id: 'deezer',
			name: 'Deezer',
			on: false,
			kinds: ['editorial', 'chart'],
			keySet: false,
			keyRequired: false,
			keyEnv: [],
			termsUrl: 'https://developers.deezer.com/termsofuse'
		},
		expect.objectContaining({ id: 'lastfm', on: false, keyRequired: true, keySet: false, health: 'no_key' }),
		expect.objectContaining({ id: 'listenbrainz', on: false, keyRequired: false })
	]);
	expect(await lists.browse({ limit: 10 })).toEqual([]);
	expect(await lists.detail('deezer:chart:0', 'maya')).toBeNull();
	expect(asked).toEqual([]);
});

test('setOn stores the switch on the settings row; off drops what was kept; an unknown id is false', async () => {
	const { app, lists, asked } = box();
	expect(lists.setOn('deezer', true)).toBe(true);
	expect(app.settings.getListsOnColumn()).toBe('["deezer"]');
	expect((await lists.browse({ limit: 10, kind: 'chart' })).length).toBeGreaterThan(0);
	const n = asked.length;
	await lists.browse({ limit: 10, kind: 'chart' });
	expect(asked).toHaveLength(n);
	lists.setOn('deezer', false);
	expect(app.settings.getListsOnColumn()).toBe('[]');
	lists.setOn('deezer', true);
	await lists.browse({ limit: 10, kind: 'chart' });
	expect(asked.length).toBeGreaterThan(n);
	expect(lists.setOn('spotify', true)).toBe(false);
});

test('a provider that needs a key stays out while on without one; with it, its lists come without art', async () => {
	const off = box();
	off.lists.setOn('lastfm', true);
	expect(await off.lists.browse({ limit: 10, tag: 'anime' })).toEqual([]);
	const { lists } = box({ env: { LASTFM_API_KEY: 'k' } });
	lists.setOn('lastfm', true);
	const refs = await lists.browse({ limit: 10, tag: 'anime' });
	expect(refs.map((r) => r.id)).toEqual(['lastfm:tag:anime', 'lastfm:chart:top']);
	expect(refs[0]!.attribution).toEqual({
		text: 'Powered by AudioScrobbler and Last.fm',
		url: 'https://www.last.fm',
		linkEachTrack: true
	});
	expect(refs.every((r) => r.art === undefined)).toBe(true);
});

test('Deezer lists keep their art and carry Deezer attribution', async () => {
	const { lists } = box();
	lists.setOn('deezer', true);
	const [first] = await lists.browse({ limit: 10, kind: 'editorial' });
	expect(first).toMatchObject({ id: 'deezer:playlist:8454338222', provider: 'deezer', art: expect.any(String) });
	expect(first!.attribution.text).toBe('Deezer');
});

test('the library first: a song already here is matched with no lookup; a Spotify row never matches', async () => {
	const here = song('m1', 'Golden', 'HUNTR/X', 194);
	const spotify = song('s1', 'GO!', 'CORTIS', 170, 'spotify');
	const { lists, looked } = box({ songs: [here, spotify] });
	lists.setOn('deezer', true);
	const d = await lists.detail('deezer:chart:0', 'maya');
	if (!d || d === 'down' || 'retryAfterSec' in d) throw new Error('no detail');
	expect(d.list.attribution.text).toBe('Deezer');
	expect(d.tracks.map((t) => [t.title, t.state])).toEqual([
		['GO!', 'pending'],
		['Golden', 'matched']
	]);
	expect(d.tracks[1]!.song).toMatchObject({ id: 'm1', title: 'Golden' });
	expect(d.tracks[0]!.song).toBeUndefined();
	expect(d.matching).toBe(true);
	await lists.matched();
	expect(looked).toEqual(['CORTIS GO!']);
});

test('one strict lookup: only a top hit with the same title, artist and length matches, and becomes a song', async () => {
	const hits = (q: string): SearchResult[] =>
		q === 'CORTIS GO!'
			? [{ source: 'youtube', sourceRef: 'yt-go', title: 'GO!', artist: 'CORTIS', durationSec: 172 }]
			: // Golden's top hit is a cover: a lower hit that is right does not count.
				[
					{
						source: 'youtube',
						sourceRef: 'yt-cover',
						title: 'Golden (cover)',
						artist: 'Some Singer',
						durationSec: 192
					},
					{ source: 'youtube', sourceRef: 'yt-golden', title: 'Golden', artist: 'HUNTR/X', durationSec: 192 }
				];
	const { app, lists, upserted } = box({ hits });
	lists.setOn('deezer', true);
	await lists.detail('deezer:chart:0', 'maya');
	await lists.matched();
	const d = await lists.detail('deezer:chart:0', 'maya');
	if (!d || d === 'down' || 'retryAfterSec' in d) throw new Error('no detail');
	expect(d.tracks.map((t) => t.state)).toEqual(['matched', 'miss']);
	expect(d.matching).toBe(false);
	expect(d.tracks[1]!.song).toBeUndefined();
	expect(upserted).toHaveLength(1);
	expect(app.mediaById.get(upserted[0]!)).toMatchObject({ source: 'youtube', sourceRef: 'yt-go' });
	expect(d.tracks[0]!.song).toMatchObject({ id: upserted[0], title: 'GO!' });
});

test('in process too, a persist provider that is down gives its last good copy marked stale, then down', async () => {
	let up = true;
	const chart = { payload: { recordings: [{ track_name: 'Made Up', artist_name: 'Nobody' }] } };
	const { lists, tick } = box({
		providers: [listenbrainz],
		fetchReply: (u) =>
			up && u.hostname === 'api.listenbrainz.org' ? Response.json(chart) : new Response('', { status: 503 })
	});
	lists.setOn('listenbrainz', true);
	expect(await lists.detail('listenbrainz:chart:week', 'maya')).not.toHaveProperty('stale');
	up = false;
	tick(7 * 3_600_000);
	expect(await lists.detail('listenbrainz:chart:week', 'maya')).toMatchObject({
		tracks: [{ title: 'Made Up' }],
		stale: true
	});
	tick(7 * DAY);
	expect(await lists.detail('listenbrainz:chart:week', 'maya')).toBe('down');
});

test('a lookup is kept 30 days, a failed one not at all; an old row is cleared by the next write', async () => {
	let fail = true;
	const { app, lists, kept, looked, tick } = box({
		hits: () => {
			if (fail) throw new Error('offline');
			return [];
		}
	});
	lists.setOn('deezer', true);
	await lists.detail('deezer:chart:0', 'maya');
	await lists.matched();
	expect(kept.size).toBe(0);
	fail = false;
	await lists.detail('deezer:chart:0', 'maya');
	await lists.matched();
	expect([...kept.values()].map((r) => r.state)).toEqual(['miss', 'miss']);
	// Deezer allows no local copy: a row's key is a digest, and no provider's artist or title is kept.
	expect([...kept.keys()].every((k) => /^[0-9a-f]{64}$/.test(k))).toBe(true);
	expect(JSON.stringify([...kept])).not.toMatch(/cortis|golden/i);
	const asked = looked.length;
	tick(29 * DAY);
	await lists.detail('deezer:chart:0', 'maya');
	await lists.matched();
	expect(looked).toHaveLength(asked);
	tick(2 * DAY);
	await lists.detail('deezer:chart:0', 'maya');
	await lists.matched();
	expect(looked).toHaveLength(asked + 2);
	expect([...kept.values()].every((r) => r.at === app.now())).toBe(true);
});

test('MBID wins in the library; an artist joined in full matches, another artist never', () => {
	const t = { title: 'Swim', artist: 'BTS', sourceUrl: 'x' };
	const a = song('a', 'Swim', 'BTS & Guest', 200);
	const b = song('b', 'Swim', 'BTSX', 200);
	const c = { ...song('c', 'Other', 'Other', 1), mbid: 'mb-1' };
	expect(libraryMatch([b, a], t)?.id).toBe('a');
	expect(libraryMatch([b], t)).toBeUndefined();
	expect(libraryMatch([a, c], { ...t, mbid: 'mb-1' })?.id).toBe('c');
	expect(libraryMatch([song('d', 'Swim', 'BTS', 260)], { ...t, durationSec: 200 })).toBeUndefined();
	expect(trackKey({ ...t, durationSec: 201 })).toBe(trackKey({ ...t, durationSec: 199 }));
});

test('a list id with no provider, an off provider, or a key the adapter does not know is null; a dead one is down', async () => {
	const { lists } = box({ fetchReply: () => new Response('', { status: 503 }) });
	expect(await lists.detail('deezer:chart:0', 'maya')).toBeNull();
	lists.setOn('deezer', true);
	expect(await lists.detail('nope:chart:0', 'maya')).toBeNull();
	expect(await lists.detail('deezer:chart:x', 'maya')).toBeNull();
	expect(await lists.detail('deezer', 'maya')).toBeNull();
	expect(await lists.detail('deezer:chart:0', 'maya')).toBe('down');
	expect(lists.admin()[0]!.health).toBe('down');
	expect(await lists.browse({ limit: 10 })).toEqual([]);
});

test('a provider error body is a refusal, not down: the list is not found', async () => {
	const { lists } = box();
	lists.setOn('deezer', true);
	expect(await lists.detail('deezer:playlist:1', 'maya')).toBeNull();
});

test('a fourth provider is one module: found by the registry, switched by admin, browsed and matched with no other edit', async () => {
	const providers = providersFrom({ './providers/deezer.ts': { provider: deezer }, './providers/fourth.ts': fourth });
	expect(providers.map((p) => p.info.id)).toEqual(['deezer', 'fourth']);
	const { lists, asked } = box({ providers, songs: [song('m1', 'Plastic Love', 'Mariya Takeuchi', 293)] });
	expect(lists.admin().map((p) => [p.id, p.on])).toEqual([
		['deezer', false],
		['fourth', false]
	]);
	lists.setOn('fourth', true);
	// The party setting offers what it can make, read off its ProviderInfo alone.
	expect(lists.options()).toEqual({
		kinds: ['generated'],
		byRegion: false,
		byTag: false,
		providers: [{ id: 'fourth', name: 'Fourth', kinds: ['generated'], byRegion: false, byTag: false }]
	});
	expect(
		(await lists.shelves({ kinds: ['generated'], regions: [], tags: [] }, 10)).map((s) => s.lists.map((l) => l.id))
	).toEqual([['fourth:mix:1']]);
	const refs = await lists.browse({ limit: 10 });
	expect(refs).toEqual([
		{
			id: 'fourth:mix:1',
			provider: 'fourth',
			kind: 'generated',
			title: 'Fourth mix',
			sourceUrl: 'https://fourth.test/mix/1',
			attribution: { text: 'Fourth', url: 'https://fourth.test', linkEachTrack: false }
		}
	]);
	const d = await lists.detail('fourth:mix:1', 'maya');
	if (!d || d === 'down' || 'retryAfterSec' in d) throw new Error('no detail');
	expect(d.tracks.map((t) => t.state)).toEqual(['matched']);
	expect(asked.every((u) => new URL(u).hostname === 'api.fourth.test')).toBe(true);
	expect(() => providersFrom({ a: { provider: fourth.provider }, b: { provider: fourth.provider } })).toThrow(
		'two providers'
	);
	expect(() => providersFrom({ a: {} })).toThrow('exports no provider');
});

test('a persist: false list never reaches disk: its titles and artists are in no table, only the lookup hash', async () => {
	// No library song and no top hit: the lookup is a miss, which is still kept (by hash) 30 days.
	const { app, lists, kept, looked } = box({ providers: [fourth.provider] });
	lists.setOn('fourth', true);
	await lists.detail('fourth:mix:1', 'maya');
	await lists.matched();
	const d = await lists.detail('fourth:mix:1', 'maya');
	if (!d || d === 'down' || 'retryAfterSec' in d) throw new Error('no detail');
	expect(d.tracks.map((t) => t.state)).toEqual(['miss']);
	expect(looked).toHaveLength(1);
	const sqlite = (app.db as unknown as { $client: { query(s: string): { all(): Record<string, unknown>[] } } }).$client;
	const tables = sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table'").all();
	const disk = JSON.stringify(tables.map((t) => sqlite.query(`SELECT * FROM "${String(t.name)}"`).all()));
	for (const s of ['Fourth mix', 'Plastic Love', 'Mariya Takeuchi', 'fourth.test']) expect(disk).not.toContain(s);
	expect([...kept.keys()]).toHaveLength(1);
	expect(JSON.stringify([...kept])).not.toMatch(/fourth|plastic|mariya/i);
});

test("one provider's 429 leaves the others answering while it backs off, not asked again", async () => {
	const { lists, asked } = box({
		providers: [deezer, fourth.provider],
		fetchReply: (u) =>
			u.hostname === 'api.deezer.com' ? new Response('', { status: 429, headers: { 'retry-after': '60' } }) : replies(u)
	});
	lists.setOn('deezer', true);
	lists.setOn('fourth', true);
	expect((await lists.browse({ limit: 10 })).map((l) => l.provider)).toEqual(['fourth']);
	expect(lists.admin().find((p) => p.id === 'deezer')).toMatchObject({ health: 'rate_limited' });
	expect(lists.admin().find((p) => p.id === 'fourth')?.health).toBeUndefined();
	const deezerAsked = () => asked.filter((u) => new URL(u).hostname === 'api.deezer.com').length;
	const before = deezerAsked();
	// While Deezer backs off it is not asked again, and Fourth's list still comes in full.
	const d = await lists.detail('fourth:mix:1', 'maya');
	if (!d || d === 'down' || 'retryAfterSec' in d) throw new Error('no detail');
	expect(d.tracks).toHaveLength(1);
	await lists.browse({ limit: 10 });
	expect(deezerAsked()).toBe(before);
});

test('options come from the providers that are on, a kind an unset optional key unlocks left out', () => {
	const { lists } = box({ env: { LASTFM_API_KEY: 'k' } });
	expect(lists.options()).toEqual({ kinds: [], byRegion: false, byTag: false, providers: [] });
	lists.setOn('deezer', true);
	lists.setOn('listenbrainz', true);
	expect(lists.options()).toMatchObject({ kinds: ['editorial', 'chart'], byRegion: false, byTag: false });
	expect(lists.options().providers.find((p) => p.id === 'listenbrainz')).toMatchObject({ kinds: ['chart'] });
	lists.setOn('lastfm', true);
	expect(lists.options()).toMatchObject({ kinds: ['editorial', 'chart', 'tag'], byRegion: true, byTag: true });
});

test('shelves: each pick a usable provider answers, holding only its own kind, country or tag; the rest left out', async () => {
	const { lists, asked } = box({ env: { LASTFM_API_KEY: 'k' } });
	const picked = { kinds: ['editorial' as const, 'community' as const], regions: ['JP'], tags: ['anime'] };
	expect(await lists.shelves(picked, 10)).toEqual([]);
	expect(asked).toEqual([]);
	lists.setOn('deezer', true);
	// Deezer makes no lists by country or tag, so only the editorial shelf is asked of it.
	const deezerOnly = await lists.shelves(picked, 10);
	expect(deezerOnly.map((s) => [s.by, s.value])).toEqual([['kind', 'editorial']]);
	expect(deezerOnly[0]!.lists.every((l) => l.kind === 'editorial' && l.provider === 'deezer')).toBe(true);
	lists.setOn('lastfm', true);
	const both = await lists.shelves(picked, 10);
	expect(both.map((s) => [s.by, s.value, s.lists.map((l) => l.id)])).toEqual([
		['kind', 'editorial', deezerOnly[0]!.lists.map((l) => l.id)],
		['region', 'JP', ['lastfm:geo:JP']],
		['tag', 'anime', ['lastfm:tag:anime']]
	]);
	// A country asks only a provider that makes lists by country.
	expect((await lists.browse({ region: 'JP', limit: 10 })).map((l) => l.provider)).toEqual(['lastfm']);
});

test('the registry finds providers by one glob over providers/, and listsOf builds one service per app', async () => {
	const src = readFileSync(join(import.meta.dir, '../../../../src/lib/server/lists/registry.ts'), 'utf8');
	expect(src).toContain(
		"import.meta.glob<{ provider?: ListProvider }>('../../../../../lists/src/providers/*.ts', { eager: true })"
	);
	const app = box().app as unknown as ListsDeps;
	const one = listsOf(app, () => [fourth.provider]);
	expect(listsOf(app, () => [])).toBe(one);
	expect((await one.admin()).map((p) => p.id)).toEqual(['fourth']);
});

test("the contract's list kinds are the lists service's, in its order (#6104)", () => {
	expect([...LIST_KINDS]).toEqual([...SERVICE_KINDS]);
});

test("the contract's list kinds are the lists service's, in its order (#6104)", () => {
	expect([...LIST_KINDS]).toEqual([...SERVICE_KINDS]);
});

test('ProviderError carries only its reason', () => {
	expect(new ProviderError('down').message).toBe('down');
});
