// ENC-API-136 (03 D-36): song search (library and online, one endpoint split by `part`), song detail and Surprise,
// through the real handlers against real repositories. Each refusal D-36 lists has a case here.
import { test, expect, afterEach, spyOn } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { thumbKey } from '$lib/server/media/thumbs';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { Crates } from '$lib/server/crates/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { forgetPerson, keepSinger } from '$lib/server/people/keep';
import { sweepGuestNights } from '$lib/server/nights/service';
import { playlistItems } from '$lib/server/db/schema';
import type { MediaResolver, SearchResult as Hit } from '$lib/server/media/resolver';
import { encodeCursor } from '$lib/server/media/online-search';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { GET as search } from '$routes/api/songs/search/+server';
import { GET as detail } from '$routes/api/songs/[mediaId]/+server';
import { GET as artist } from '$routes/api/songs/artist/[name]/+server';
import { GET as coverRoute } from '$routes/api/songs/[mediaId]/cover/+server';
import { GET as surprise } from '$routes/api/room/surprise/+server';
import { routeEvent } from '../../server/http/route-event';
import {
	EMPTY_SONG_PROFILE,
	type ArtistSongs,
	rangeBarFractions,
	rangeLabel,
	type Media,
	type SearchLibraryResult,
	type SearchOnlineResult,
	type Song,
	type SongDetail
} from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

const media = (id: string, title: string, artist = 'Band', ready = true): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title,
	artist,
	durationSec: 200,
	stemStatus: ready ? 'ready' : 'none',
	lyricsStatus: 'ready',
	...(ready ? { instrumentalRef: `derived/stems/${id}-instrumental.flac` } : {}),
	songProfile: EMPTY_SONG_PROFILE
});

/** A source that answers `hits`, or throws when `hits` is an Error (no network). */
const source = (kind: 'youtube' | 'local' | 'spotify', hits: Hit[] | Error = []): MediaResolver =>
	({ kind, search: async () => (hits instanceof Error ? Promise.reject(hits) : hits) }) as MediaResolver;

function installApp(songs: Media[] = []) {
	const db = migratedDb();
	const room = new RoomRepository(db).ensureActive(T0);
	seedRows(db, { participants: ['other-night', 's9'], room: room.id, media: songs.map((m) => m.id) });
	const entries: { id: string; singerId: string; mediaId: string; status: string }[] = [];
	const upserted: string[] = [];
	const app = {
		db,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playLog: new PlayLog(db),
		playlists: new Playlists(db),
		crates: new Crates(db),
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		presence: new PresenceTracker(),
		outbox: quietOutbox(),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-search'),
		mediaById: new Map(songs.map((m) => [m.id, m])),
		pendingDeletes: new Set<string>(),
		state: { entries },
		canMake: true,
		// The box's make rate per source (#5160): none measured unless a test sets one.
		rate: null as number | null,
		workerHub: { canMake: () => app.canMake, makeSecPerAudioSec: () => app.rate },
		// Songs whose making failed tonight (D-11): Search lists them as `cant`.
		failed: new Set<string>(),
		jobs: { songFailed: (id: string) => app.failed.has(id) },
		media: { upsert: (m: Media) => void upserted.push(m.id) },
		ytmusic: source('youtube') as MediaResolver | undefined,
		youtube: undefined as MediaResolver | undefined,
		localLibrary: source('local') as MediaResolver | undefined,
		spotify: undefined as MediaResolver | undefined,
		upserted,
		// Boot's sidecar restore has ended unless a test says otherwise (#3451).
		restoring: false,
		restoringMedia: () => app.restoring,
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
type App = ReturnType<typeof installApp>;
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	delete process.env.ENCORE_FIXTURES;
	delete (globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__;
});

const jar = (token?: string) => ({ get: (n: string) => (n === SESSION_COOKIE ? token : undefined), set: () => {} });
const joined = (app: App, name = 'Theo') => {
	const s = app.singers.create(name, 1, T0, app.activeRoomId);
	return { id: s.id, cookies: jar(s.sessionToken) };
};
type Who = { cookies: ReturnType<typeof jar> };
function event(who: Who, path: string, params: Record<string, string> = {}, address = '10.1.0.9') {
	const url = new URL(path, 'http://192.168.1.20:3000');
	const request = new Request(url, { headers: { host: url.host } });
	return routeEvent({
		request,
		url,
		cookies: who.cookies,
		params,
		getClientAddress: () => address,
		route: { id: path }
	}) as never;
}
const json = async (r: Response) => (await r.json()) as { ok: boolean; code?: string; data?: any };
const find = (who: Who, q: string, extra = '') =>
	search(event(who, `/api/songs/search?q=${encodeURIComponent(q)}${extra}`));
/** A query the person settled on: the one request that may be logged (#2498). */
const settle = (who: Who, q: string) => find(who, q, '&log=1');

test('D-36: every endpoint needs a joined singer (401 not_joined) and answers private, no-store', async () => {
	const app = installApp([media('m1', 'Halo')]);
	const nobody = { cookies: jar() };
	for (const r of [
		await find(nobody, 'halo'),
		await detail(event(nobody, '/api/songs/m1', { mediaId: 'm1' })),
		await surprise(event(nobody, '/api/room/surprise'))
	]) {
		expect(r.status).toBe(401);
		expect(await json(r)).toMatchObject({ ok: false, code: 'not_joined' });
	}
	const ok = await find(joined(app), 'halo');
	expect(ok.headers.get('cache-control')).toBe('private, no-store');
});

test('A-26: an admin who is not a guest searches the library only, never online and never the chips', async () => {
	const app = installApp([media('m1', 'Halo')]);
	const token = app.hostKey.open(T0);
	const admin = { cookies: { get: (n: string) => (n === ADMIN_COOKIE ? token : undefined), set: () => {} } };
	const r = await find(admin as never, 'halo', '&part=library');
	expect(r.status).toBe(200);
	expect(((await json(r)).data as SearchLibraryResult).ready.map((s) => s.id)).toEqual(['m1']);
	expect((await find(admin as never, 'halo', '&part=online')).status).toBe(400);
	expect((await find(admin as never, '')).status).toBe(400);
});

test('D-36: part=library matches title or artist, ready first by plays, held while nothing can make songs', async () => {
	const app = installApp([
		media('m1', 'Halo', 'Beyonce'),
		media('m2', 'Halo Theme', 'Choir'),
		media('m3', 'Crazy in Love', 'Beyonce'),
		media('m4', 'Halo (live)', 'Band', false)
	]);
	app.playLog.record('m2', 'e1', T0 - 1000);
	const me = joined(app);
	const r = (await json(await find(me, ' HALO '))).data as SearchLibraryResult;
	expect(r).toMatchObject({ part: 'library', q: 'HALO', total: 3, cant: [] });
	expect(r.ready.map((s) => [s.id, s.state])).toEqual([
		['m2', 'ready'],
		['m1', 'ready'],
		['m4', 'prep']
	]);
	// Each carries its plays on this box (C2's "Sung N× here"); a song never played carries none.
	expect(r.ready.map((s) => s.sung)).toEqual([1, undefined, undefined]);
	// Equal plays: by title.
	expect(((await json(await find(me, 'beyonce'))).data as SearchLibraryResult).ready.map((s) => s.id)).toEqual([
		'm3',
		'm1'
	]);
	expect(((await json(await find(me, 'halo', '&limit=1'))).data as SearchLibraryResult).ready).toHaveLength(1);
	app.canMake = false;
	expect(((await json(await find(me, 'live'))).data as SearchLibraryResult).ready[0]?.state).toBe('held');
	// D-11: its making failed, so it can't be made tonight: listed apart, never held or offered as an Add.
	app.failed.add('m4');
	const cant = (await json(await find(me, 'live'))).data as SearchLibraryResult;
	expect([cant.ready, cant.cant.map((s) => [s.id, s.state])]).toEqual([[], [['m4', 'cant']]]);
});

test('D-36: a malformed search is 400 bad_request', async () => {
	const app = installApp();
	const me = joined(app);
	for (const bad of [
		await find(me, 'x'.repeat(101)),
		await find(me, 'halo', '&part=everything'),
		await find(me, 'halo', '&limit=0'),
		await find(me, 'halo', '&limit=51'),
		await find(me, 'ha', '&part=online')
	])
		expect(await json(bad)).toMatchObject({ ok: false, code: 'bad_request' });
});

test('D-36: the door shows my recent queries and the room’s shared ones; a query that found nothing is not kept', async () => {
	const app = installApp([media('m1', 'Halo'), media('m2', 'Dancing Queen')]);
	const theo = joined(app, 'Theo');
	const maya = joined(app, 'Maya');
	await settle(theo, 'Halo');
	await settle(theo, 'nothing like this');
	app.clock += 1000;
	await settle(theo, 'queen');
	await settle(maya, 'queen');
	expect((await json(await find(theo, ''))).data).toEqual({
		part: 'suggest',
		recent: ['queen', 'halo'],
		tonight: ['queen']
	});
	expect((await json(await find(maya, ''))).data).toEqual({ part: 'suggest', recent: ['queen'], tonight: ['queen'] });
});

test('#2498: only a settled query is logged, and it replaces the same singer’s recent prefixes of it', async () => {
	const app = installApp([media('m1', 'Sweet Caroline'), media('m2', 'Halo')]);
	const theo = joined(app, 'Theo');
	const maya = joined(app, 'Maya');
	// Typing: each keystroke's library request leaves no trace.
	for (const q of ['c', 'ca', 'car']) await find(theo, q);
	expect(app.searchLog.recent({ singerId: theo.id, personId: null })).toEqual([]);
	// Settled on each in turn: only the longest stays; another singer's prefix and an unrelated query stay too.
	await settle(maya, 'ca');
	await settle(theo, 'halo');
	for (const q of ['c', 'ca', 'car']) {
		app.clock += 1000;
		await settle(theo, q);
	}
	expect(app.searchLog.recent({ singerId: theo.id, personId: null })).toEqual(['car', 'halo']);
	expect(app.searchLog.recent({ singerId: maya.id, personId: null })).toEqual(['ca']);
	// A prefix logged more than 5 minutes before is a search of its own.
	app.clock += 5 * 60_000 + 1;
	await settle(theo, 'caroline');
	expect(app.searchLog.recent({ singerId: theo.id, personId: null })).toEqual(['caroline', 'car', 'halo']);
});

test('D-36: Delete me takes the person’s logged searches, by person and by each singer row of theirs', async () => {
	const app = installApp([media('m1', 'Halo'), media('m2', 'Dancing Queen')]);
	const theo = joined(app, 'Theo');
	const maya = joined(app, 'Maya');
	await settle(theo, 'halo');
	const { person } = keepSinger(app as never, app.singers.byId(theo.id)!);
	// A later night under the kept person logs by person; the first night's row is the singer's alone.
	app.searchLog.log(app.activeRoomId, { singerId: 'other-night', personId: person.id }, 'queen', app.now());
	await settle(maya, 'queen');
	forgetPerson(app as never, person.id);
	expect(app.searchLog.recent({ singerId: theo.id, personId: person.id })).toEqual([]);
	expect(app.searchLog.recent({ singerId: maya.id, personId: null })).toEqual(['queen']);
});

test('D-36: someone who chose not to keep their nights has no searches logged', async () => {
	const app = installApp([media('m1', 'Halo')]);
	const theo = joined(app, 'Theo');
	app.nights.setRecording([theo.id], false, T0);
	await settle(theo, 'halo');
	expect((await json(await find(theo, ''))).data).toMatchObject({ recent: [] });
});

test('D-36: the daily sweep deletes week-old searches even when nobody searches', async () => {
	const app = installApp([media('m1', 'Halo')]);
	const theo = joined(app, 'Theo');
	await settle(theo, 'halo');
	app.clock += 7 * 86_400_000 + 1;
	sweepGuestNights(app as never);
	expect(app.searchLog.recent({ singerId: theo.id, personId: null })).toEqual([]);
});

test('D-36: part=online materialises new hits as prep, leaves library matches out, keeps 3 versions per title', async () => {
	const app = installApp([media('m1', 'Halo')]);
	const hit = (ref: string, title: string): Hit => ({ source: 'youtube', sourceRef: ref, title, durationSec: 200 });
	app.ytmusic = source('youtube', [
		{ ...hit('ref-m1', 'Halo') },
		hit('v1', 'Halo'),
		hit('v2', 'Halo'),
		hit('v3', 'Halo (Karaoke Version)'),
		hit('v4', 'Halo'),
		hit('v5', 'Halo Again')
	]);
	const r = (await json(await find(joined(app), 'halo', '&part=online'))).data as SearchOnlineResult;
	// m1 is the library part's already; "Halo" keeps 3 versions, the karaoke one first; "Halo Again" is its own title.
	expect(r).toMatchObject({ part: 'online', q: 'halo', clipped: false });
	expect(r.online.map((s) => s.title)).toEqual(['Halo (Karaoke Version)', 'Halo', 'Halo', 'Halo Again']);
	expect(r.online.every((s) => s.state === 'prep')).toBe(true);
	expect(r.online.map((s) => s.id)).not.toContain('m1');
	expect(app.upserted).toHaveLength(5);
	// Those hits are the library's now, so a second search lists them there, not here; fresh ones show the limit.
	app.ytmusic = source('youtube', [hit('w1', 'Dancing Queen'), hit('w2', 'Waterloo')]);
	const one = (await json(await find(joined(app, 'Bo'), 'abba', '&part=online&limit=1'))).data as SearchOnlineResult;
	expect(one).toMatchObject({ clipped: true });
	expect(one.online).toHaveLength(1);
	// Every source unreachable: 503 offline_worker, the library part unaffected.
	app.ytmusic = source('youtube', new Error('offline'));
	app.localLibrary = source('local', new Error('offline'));
	expect(await json(await find(joined(app, 'Ana'), 'halo', '&part=online'))).toMatchObject({ code: 'offline_worker' });
});

test('AT-BE-01 (ENC-NGBE-001): page 2 of "queen" online is 12 new results and a next cursor; none after the end', async () => {
	const app = installApp();
	const all: Hit[] = Array.from({ length: 30 }, (_, i) => ({
		source: 'youtube',
		sourceRef: `q${i}`,
		title: `Queen song ${i}`,
		durationSec: 200
	}));
	// A source that honours `limit`, as every real one does.
	app.ytmusic = { kind: 'youtube', search: async (_q: string, n: number) => all.slice(0, n) } as MediaResolver;
	app.localLibrary = undefined;
	const me = joined(app);
	const page = async (cursor?: string) =>
		(await json(await find(me, 'queen', `&part=online${cursor ? `&cursor=${cursor}` : ''}`)))
			.data as SearchOnlineResult;
	const p1 = await page();
	const p2 = await page(p1.next);
	const p3 = await page(p2.next);
	expect([p1.online.length, p2.online.length, p3.online.length]).toEqual([12, 12, 6]);
	const ids = [...p1.online, ...p2.online, ...p3.online].map((s) => s.title);
	expect(new Set(ids).size).toBe(30);
	expect([typeof p1.next, typeof p2.next, p3.next]).toEqual(['string', 'string', undefined]);
	// A cursor is online paging only, and one this server did not write is refused: a forged skip too, which would
	// make a source fetch many times a real page.
	const forged = encodeCursor({ page: 1, at: { youtube: { token: null, skip: 1000 } } });
	for (const extra of [`&part=library&cursor=${p1.next}`, '&part=online&cursor=bogus', `&part=online&cursor=${forged}`])
		expect(await json(await find(me, 'queen', extra))).toMatchObject({ ok: false, code: 'bad_request' });
});

test('#5160: a song still to be made carries the box’s own make time; none while the box has no rate', async () => {
	const app = installApp([media('m1', 'Halo', 'Beyonce'), media('m4', 'Halo (live)', 'Band', false)]);
	const tags = async (name: string) =>
		((await json(await find(joined(app, name), 'halo'))).data as SearchLibraryResult).ready.map((s) => [
			s.id,
			s.makeMin
		]);
	expect(await tags('Ana')).toEqual([
		['m1', undefined],
		['m4', undefined]
	]);
	// 2.1 s of making per second of a 200 s song: 420 s, 7 min. A ready song never carries one.
	app.rate = 2.1;
	expect(await tags('Bo')).toEqual([
		['m1', undefined],
		['m4', 7]
	]);
});

const coverPath = (id: string, url: string) => `/api/songs/${id}/cover?v=${thumbKey(url).slice(0, 12)}`;

test('#5484: search songs carry the box’s cover path as `art`; a cover off the allowlist or none carries no art', async () => {
	const cover = 'https://lh3.googleusercontent.com/moon=w120-h120';
	const shelf = 'https://i.ytimg.com/vi/ref-m0/mqdefault.jpg';
	const app = installApp([
		{ ...media('m0', 'Moon Song One'), thumbnail: shelf },
		{ ...media('m1', 'Moon Song Two'), thumbnail: 'http://example.test/m1.jpg' }
	]);
	const hit = (ref: string, thumbnail?: string): Hit => ({
		source: 'youtube',
		sourceRef: ref,
		title: `Moon ${ref}`,
		durationSec: 200,
		...(thumbnail ? { thumbnail } : {})
	});
	app.ytmusic = source('youtube', [
		hit('v1', cover),
		hit('v2', 'javascript:alert(1)'),
		hit('v3'),
		hit('v4', 'https://evil.example/moon.jpg')
	]);
	const r = (await json(await find(joined(app), 'moon', '&part=online'))).data as SearchOnlineResult;
	expect(r.online.map((s) => s.art)).toEqual([coverPath(r.online[0]!.id, cover), undefined, undefined, undefined]);
	const lib = (await json(await find(joined(app, 'Bo'), 'moon song', '&part=library'))).data as SearchLibraryResult;
	// Ready tonight: a library song keeps its stored cover; an http one draws the groove.
	expect(Object.fromEntries(lib.ready.map((s) => [s.id, s.art]))).toEqual({
		m0: coverPath('m0', shelf),
		m1: undefined
	});
});

test('#5484: the cover route needs a session, 404s an unknown song or one off the allowlist, and serves from the cache', async () => {
	const shelf = 'https://i.ytimg.com/vi/ref-m0/mqdefault.jpg';
	const app = installApp([
		{ ...media('m0', 'Moon'), thumbnail: shelf },
		{ ...media('m1', 'Off'), thumbnail: 'https://evil.example/m1.jpg' }
	]);
	const dir = mkdtempSync(join(tmpdir(), 'encore-covers-'));
	const before = process.env.ENCORE_DERIVED_DIR;
	process.env.ENCORE_DERIVED_DIR = dir;
	const net = spyOn(globalThis, 'fetch');
	try {
		const ask = (who: Who, id: string) => coverRoute(event(who, `/api/songs/${id}/cover`, { mediaId: id }));
		expect(await json(await ask({ cookies: jar() }, 'm0'))).toMatchObject({ code: 'not_joined' });
		const me = joined(app);
		expect((await ask(me, 'no-such-song')).status).toBe(404);
		// A stored cover off the allowlist is never fetched.
		expect((await ask(me, 'm1')).status).toBe(404);
		mkdirSync(join(dir, 'thumbs'));
		writeFileSync(join(dir, 'thumbs', thumbKey(shelf)), 'jpeg-bytes');
		const hit = await ask(me, 'm0');
		expect(hit.status).toBe(200);
		expect(hit.headers.get('content-type')).toBe('image/jpeg');
		expect(await hit.text()).toBe('jpeg-bytes');
		expect(net).not.toHaveBeenCalled();
	} finally {
		net.mockRestore();
		if (before === undefined) delete process.env.ENCORE_DERIVED_DIR;
		else process.env.ENCORE_DERIVED_DIR = before;
		rmSync(dir, { recursive: true, force: true });
	}
});

test("#4084: part=online leaves out another singer's hidden Surprise song; its singer still gets it", async () => {
	// The library row's title doesn't match `live`, so only the Surprise filter keeps the source's hit for it out.
	const app = installApp([media('m1', 'Halo')]);
	const alice = joined(app, 'Alice');
	const bob = joined(app, 'Bob');
	app.state.entries.push({ id: 'e1', singerId: alice.id, mediaId: 'm1', status: 'queued', surprise: true } as never);
	const hit = (ref: string, title: string): Hit => ({ source: 'youtube', sourceRef: ref, title, durationSec: 200 });
	app.ytmusic = source('youtube', [hit('ref-m1', 'Halo Live'), hit('v1', 'Halo Live Again')]);
	const ids = async (who: Who) =>
		((await json(await find(who, 'live', '&part=online'))).data as SearchOnlineResult).online.map((s) => s.id);
	expect(await ids(alice)).toContain('m1');
	// A fresh hit beside it, since Alice's search made `v1` a library song.
	app.ytmusic = source('youtube', [hit('ref-m1', 'Halo Live'), hit('v2', 'Halo Live Once More')]);
	const bobs = await ids(bob);
	expect(bobs).not.toContain('m1');
	expect(bobs).toHaveLength(1);
});

test('D-36: more than 20 searches in 10 s from one singer is 429 with Retry-After: 1', async () => {
	const app = installApp([media('m1', 'Halo')]);
	const me = joined(app);
	for (let i = 0; i < 20; i++) expect((await find(me, 'halo')).status).toBe(200);
	const over = await find(me, 'halo');
	expect(over.status).toBe(429);
	expect(over.headers.get('retry-after')).toBe('1');
	app.clock += 10_000;
	expect((await find(me, 'halo')).status).toBe(200);
});

test('#5318: each part has its own count, so a query asking both parts spends one search of each', async () => {
	const app = installApp([media('m1', 'Halo')]);
	app.ytmusic = source('youtube', []);
	const me = joined(app);
	for (let i = 0; i < 20; i++) {
		expect((await find(me, 'halo')).status).toBe(200);
		expect((await find(me, 'halo', '&part=online')).status).toBe(200);
	}
	expect((await find(me, 'halo')).status).toBe(429);
	expect((await find(me, 'halo', '&part=online')).status).toBe(429);
});

test('#5332: part=library matches every word of the query, in any order, across title and artist', async () => {
	const app = installApp([media('m1', 'Bohemian Rhapsody')]);
	const r = (await json(await find(joined(app), 'rhapsody bohemian'))).data as SearchLibraryResult;
	expect(r.ready.map((s) => s.id)).toEqual(['m1']);
});

test('D-36: song detail answers any library song with the caller’s own playlists that hold it; 404 otherwise', async () => {
	const app = installApp([media('m1', 'Halo', 'Band', false)]);
	const theo = joined(app, 'Theo');
	const maya = joined(app, 'Maya');
	const mine = app.playlists.create({ singerId: theo.id, personId: null }, 'Belters', T0);
	const hers = app.playlists.create({ singerId: maya.id, personId: null }, 'Hers', T0);
	for (const [id, playlistId] of [
		['i1', mine.id],
		['i2', hers.id]
	])
		app.db
			.insert(playlistItems)
			.values({
				id,
				playlistId,
				mediaRefSource: 'youtube',
				mediaRef: 'ref-m1',
				title: 'Halo',
				position: 0,
				addedAt: T0
			})
			.run();
	const d = (await json(await detail(event(theo, '/api/songs/m1', { mediaId: 'm1' })))).data;
	expect(d).toEqual({
		song: expect.objectContaining({ id: 'm1', state: 'prep' }),
		savedIn: [mine.id],
		artist: 'Band'
	});
	expect(await json(await detail(event(theo, '/api/songs/ghost', { mediaId: 'ghost' })))).toMatchObject({
		code: 'not_found'
	});
});

test('AT-SR-11: an artist list is their songs by the confirmed artist first, ready ones first; none is null', async () => {
	const topic = { ...media('m1', 'Dancing Queen', 'ABBA - Topic'), artistCanonical: 'ABBA' };
	const app = installApp([
		media('m2', 'Waterloo', 'ABBA'),
		media('m3', 'Fernando', 'ABBA', false),
		topic,
		media('m4', 'Bohemian Rhapsody', 'Queen')
	]);
	const theo = joined(app);
	const list = (await json(await artist(event(theo, '/api/songs/artist/ABBA', { name: 'ABBA' })))).data as ArtistSongs;
	expect(list.songs.map((s) => [s.title, s.state])).toEqual([
		['Dancing Queen', 'ready'],
		['Waterloo', 'ready'],
		['Fernando', 'prep']
	]);
	expect((await artist(event(theo, '/api/songs/artist/Nobody', { name: 'Nobody' }))).status).toBe(404);
	// The Song page's Go to names the confirmed artist, not the uploader.
	const d = (await json(await detail(event(theo, '/api/songs/m1', { mediaId: 'm1' })))).data as { artist?: string };
	expect(d.artist).toBe('ABBA');
});

// #3451: on a box booted without its SQLite index, a song is back only once the sidecar restore reaches it.
test('song detail of a song not yet back is a retryable 503 starting while boot restores, then 404', async () => {
	const app = installApp([media('m1', 'Halo')]);
	const theo = joined(app);
	app.restoring = true;
	const early = await detail(event(theo, '/api/songs/ghost', { mediaId: 'ghost' }));
	expect(early.status).toBe(503);
	expect(early.headers.get('retry-after')).toBe('2');
	expect(early.headers.get('cache-control')).toBe('private, no-store');
	expect(await early.json()).toEqual({ ok: false, code: 'starting', retryable: true });
	// A song already back answers as usual.
	expect((await detail(event(theo, '/api/songs/m1', { mediaId: 'm1' }))).status).toBe(200);
	app.restoring = false;
	const late = await detail(event(theo, '/api/songs/ghost', { mediaId: 'ghost' }));
	expect(late.status).toBe(404);
	expect(late.headers.get('retry-after')).toBeNull();
});

test('G-10: song detail and Surprise carry the song’s plays on this box (C2’s "Sung N× here"); none for never played', async () => {
	const app = installApp(['a', 'b', 'c'].map((id) => media(id, `Song ${id}`)));
	app.playLog.record('a', 'e1', T0 - 2000);
	app.playLog.record('a', 'e2', T0 - 1000);
	const me = joined(app);
	const sungOf = async (id: string) =>
		((await json(await detail(event(me, `/api/songs/${id}`, { mediaId: id })))).data as SongDetail).song.sung;
	expect(await sungOf('a')).toBe(2);
	expect(await sungOf('b')).toBeUndefined();
	const picked = new Map<string, number | undefined>();
	for (let i = 0; i < 40; i++) {
		const s = (await json(await surprise(event(me, '/api/room/surprise')))).data.song as Song;
		picked.set(s.id, s.sung);
	}
	expect(picked.get('a')).toBe(2);
	expect(picked.get('b')).toBeUndefined();
});

test('AT-BE-11 (ENC-NGBE-010): song detail carries the measured range, Key +2 shifts the readout; none without data', async () => {
	const ranged = {
		...media('r', 'Ranged'),
		songProfile: { ...EMPTY_SONG_PROFILE, lowMidi: 45, highMidi: 71, p05Midi: 50, p95Midi: 67, histogram: [1, 2] }
	};
	const app = installApp([ranged, media('n', 'No range')]);
	const me = joined(app);
	const songOf = async (id: string) =>
		((await json(await detail(event(me, `/api/songs/${id}`, { mediaId: id })))).data as SongDetail).song;
	const r = (await songOf('r')).range;
	// The four range fields only: no histogram, key or loudness on the wire.
	expect(r).toEqual({ lowMidi: 45, highMidi: 71, p05Midi: 50, p95Midi: 67 });
	expect(rangeLabel(r)).toBe('D3 - G4');
	expect(rangeLabel(r, 2)).toBe('E3 - A4');
	expect(rangeBarFractions(r, 2)!.blockLo - rangeBarFractions(r)!.blockLo).toBeCloseTo(2 / 48);
	expect('range' in (await songOf('n'))).toBe(false);
	// Search results stay lean: the range rides only on detail and the room's songs.
	const hits = (await json(await find(me, 'Ranged', '&part=library'))).data as SearchLibraryResult;
	expect(hits.ready[0]).not.toHaveProperty('range');
});

test('D-36: Surprise picks a ready song not in the line, not sung tonight and not the last pick; `song: null` under 3', async () => {
	const songs = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => media(id, `Song ${id}`));
	const app = installApp([...songs, media('p', 'Not made', 'Band', false)]);
	const me = joined(app);
	app.state.entries.push({ id: 't1', singerId: me.id, mediaId: 'a', status: 'queued' });
	app.nights.record(
		{
			roomId: app.activeRoomId,
			singerId: 's9',
			personId: null,
			mediaId: 'b',
			entryId: 'e9',
			startedAt: T0 - 300_000,
			endedAt: T0 - 60_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
	// a is in the line, b was sung tonight, c is the last pick, p is not made: d, e and f qualify.
	const picks = new Set<string>();
	for (let i = 0; i < 60; i++)
		picks.add((await json(await surprise(event(me, '/api/room/surprise?not=c')))).data.song.id);
	expect([...picks].sort()).toEqual(['d', 'e', 'f']);
	// e joins the line: two left is "library too small".
	app.state.entries.push({ id: 't2', singerId: 'someone', mediaId: 'e', status: 'queued' });
	const few = await surprise(event(me, '/api/room/surprise?not=c'));
	expect(few.status).toBe(200);
	expect(await json(few)).toEqual({ ok: true, data: { song: null } });
});

test('D-36: Surprise takes a seed only in a fixture build with ENCORE_FIXTURES=1 from loopback; the same seed, the same song', async () => {
	const app = installApp(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => media(id, `Song ${id}`)));
	const me = joined(app);
	const seeded = (address: string) => {
		const url = new URL('http://127.0.0.1:3000/api/room/surprise?seed=42');
		const request = new Request(url);
		return surprise(
			routeEvent({ request, url, cookies: me.cookies, params: {}, getClientAddress: () => address }) as never
		);
	};
	expect(await json(await seeded('127.0.0.1'))).toMatchObject({ code: 'bad_request' });
	process.env.ENCORE_FIXTURES = '1';
	// The env alone is not enough: a release build has no seed (#3934 review).
	expect(await json(await seeded('127.0.0.1'))).toMatchObject({ code: 'bad_request' });
	(globalThis as Record<PropertyKey, unknown>).__ENCORE_FIXTURES__ = true;
	expect(await json(await seeded('10.1.0.9'))).toMatchObject({ code: 'bad_request' });
	const first = (await json(await seeded('127.0.0.1'))).data.song.id;
	expect((await json(await seeded('127.0.0.1'))).data.song.id).toBe(first);
});
