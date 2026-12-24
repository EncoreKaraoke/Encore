// ENC-API-346 (D-46; A-13 storage, A-14 network, A-15 sources, A-16 rules): the box settings routes, admin only, each
// answering its own shape. Storage runs on real files under a temporary MEDIA_DIR, so the clear is the retention
// pass's own eviction.
import { test, expect, beforeEach, afterEach } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { SavedWorkers } from '$lib/server/jobs/saved-workers-repository';
import { LocalMediaStore } from '$lib/server/media/store';
import type { MediaLibrary } from '$lib/server/media/repository';
import { checkNetwork, hereOrigin, networkOf } from '$lib/server/admin/box-settings';
import { CLEAR_AFTER_MS } from '$lib/server/admin/storage';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';

type BoxApp = Parameters<typeof networkOf>[0];
import * as rules from '$routes/api/admin/rules/+server';
import * as network from '$routes/api/admin/network/+server';
import { POST as checkRoute } from '$routes/api/admin/network/check/+server';
import { GET as sourcesRoute } from '$routes/api/admin/sources/+server';
import { GET as storageRoute } from '$routes/api/admin/storage/+server';
import { POST as clearRoute } from '$routes/api/admin/storage/clear/+server';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const GUEST_TOKEN = 'a-joined-guest';
const NOW = T0 + CLEAR_AFTER_MS + 86_400_000;

let root: string;
let savedMediaDir: string | undefined;
beforeEach(() => {
	savedMediaDir = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'enc-box-'));
	process.env.MEDIA_DIR = root;
});
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	if (savedMediaDir === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = savedMediaDir;
	rmSync(root, { recursive: true, force: true });
});

const file = (rel: string, bytes: number) => {
	mkdirSync(join(root, rel, '..'), { recursive: true });
	writeFileSync(join(root, rel), Buffer.alloc(bytes, 1));
};
const song = (id: string): Media => ({
	id,
	source: 'local',
	sourceRef: `library/${id}.flac`,
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

function install(songs: Media[] = []) {
	const db = migratedDb();
	const published: { type: string }[] = [];
	const entries: { id: string; mediaId: string; status: string }[] = [];
	const online: { workerId: string; capabilities: string[]; warnings?: { code: string; text: string }[] }[] = [];
	const savedWorkers = new SavedWorkers(db);
	// Each song's library facts, as its row holds them.
	const lib = new Map<string, MediaLibrary>(
		songs.map((m) => [m.id, { addedAt: T0, playCount: 0, lastPlayedAt: null, kept: false }])
	);
	const app = {
		db,
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-box'),
		settings: new SettingsRepository(db),
		people: { byDevice: () => null, adminName: () => null },
		// One joined guest, for the 403 `admin_only` case.
		singers: { bySessionToken: (t?: string) => (t === GUEST_TOKEN ? { id: 'guest-1', roomId: 'room-1' } : null) },
		savedWorkers,
		workers: { get: () => null, list: () => [] },
		workerHub: { workers: () => online, configure: async () => ({ ok: true }) },
		attempts: { finishedSince: () => [] },
		mediaById: new Map(songs.map((m) => [m.id, m])),
		media: {
			listReady: () => songs.filter((m) => m.stemStatus === 'ready'),
			upsert: () => {},
			librariesById: () => lib,
			isKept: (id: string) => lib.get(id)?.kept === true
		},
		mediaStore: new LocalMediaStore(),
		pendingDeletes: { has: () => false },
		playlists: { lastAddedByOrigin: () => new Map() },
		state: { entries },
		jobs: { supersedeForRerun: () => {} },
		checks: { list: () => [] },
		activeRoomId: 'room-1',
		publish: (e: { type: string }) => void published.push(e),
		now: () => NOW
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const admin = { [ADMIN_COOKIE]: app.hostKey.open(NOW) };
	return { app, published, entries, online, admin, lib };
}

const jar = (values: Record<string, string>) => ({ get: (n: string) => values[n], set() {}, delete() {} });
function event(path: string, values: Record<string, string>, method = 'GET', body?: unknown) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) })
	});
	return routeEvent({ request, url, cookies: jar(values), params: {}, route: { id: path } }) as never;
}
const data = async <T>(r: Response) => ((await r.json()) as { data: T }).data;

/** Every box route once, as `values` sends it. */
const everyRoute = async (values: Record<string, string>) => [
	await rules.GET(event('/api/admin/rules', values)),
	await rules.PUT(event('/api/admin/rules', values, 'PUT', { perSinger: 2 })),
	await network.GET(event('/api/admin/network', values)),
	await network.PUT(event('/api/admin/network', values, 'PUT', { joinOrigin: ORIGIN })),
	await network.DELETE(event('/api/admin/network', values, 'DELETE')),
	await checkRoute(event('/api/admin/network/check', values, 'POST')),
	await sourcesRoute(event('/api/admin/sources', values)),
	await storageRoute(event('/api/admin/storage', values)),
	await clearRoute(event('/api/admin/storage/clear', values, 'POST', { expectBytes: 0 }))
];
const answer = async (r: Response) => [r.status, ((await r.json()) as { code: string }).code];

test('every box route is the admin’s only: 401 not_joined without a session, a forged one included', async () => {
	install();
	const sessions: Record<string, string>[] = [{}, { [ADMIN_COOKIE]: 'forged' }];
	for (const values of sessions)
		for (const r of await everyRoute(values)) expect(await answer(r)).toEqual([401, 'not_joined']);
});

test('#2575: a joined guest gets 403 admin_only on every box route, and nothing is written', async () => {
	const { app } = install();
	// `getGlobal()` doesn't carry the kept proxy, so DELETE's write is checked on its own.
	app.settings.setProxyOrigin('https://karaoke.example');
	const before = { global: app.settings.getGlobal(), profile: app.settings.getProfile() };
	for (const r of await everyRoute({ encore_singer: GUEST_TOKEN }))
		expect(await answer(r)).toEqual([403, 'admin_only']);
	expect({ global: app.settings.getGlobal(), profile: app.settings.getProfile() }).toEqual(before);
	expect(app.settings.getProxyOrigin()).toBe('https://karaoke.example');
});

test('rules: GET is Rules; `upgrade` is the profile’s stems.autoUpgrade, saved through the profile', async () => {
	const { app, admin } = install();
	expect(await data(await rules.GET(event('/api/admin/rules', admin)))).toMatchObject({
		perSinger: 10,
		floor: 10,
		maxPhones: 20,
		maxPhonesFromEnv: false,
		upgrade: true, // on by default, Mel-Band Kim after htdemucs (#6015)
		upgradeModel: { id: 'melband-kim-vocal-2', downloaded: false }
	});
	const res = await rules.PUT(event('/api/admin/rules', admin, 'PUT', { upgrade: false, perSinger: 0 }));
	expect(await data(res)).toMatchObject({ upgrade: false, perSinger: 0 });
	expect(app.settings.getProfile().stems.autoUpgrade).toBe(false);
	expect(app.settings.getGlobal().maxProcessesPerSinger).toBe(0);
});

test('AT-SET-03 (ENC-NGSET-001): Processing at once below the room’s Songs in queue is 409 below_queue_limit, nothing saved', async () => {
	const { app, admin, published } = install();
	const put = (perSinger: number) => rules.PUT(event('/api/admin/rules', admin, 'PUT', { perSinger }));
	// Defaults: both 10. 5 is under the room's 10.
	const refused = await put(5);
	expect(refused.status).toBe(409);
	expect(await refused.json()).toMatchObject({ code: 'below_queue_limit', detail: { floor: '10' } });
	expect(app.settings.getGlobal().maxProcessesPerSinger).toBe(10);
	expect(published).toHaveLength(0);
	// At the floor, above it and No limit (0) all save.
	for (const ok of [10, 14, 0]) expect((await put(ok)).status).toBe(200);
	// While the room's Songs in queue is No limit, Processing at once must be No limit too: any cap is refused.
	seedRows(app.db, { rooms: ['room-1'] });
	app.settings.setRoom({ songsPerGuest: null }, 'room-1');
	expect(await data(await rules.GET(event('/api/admin/rules', admin)))).toMatchObject({ floor: null, perSinger: 0 });
	for (const capped of [20, 5]) {
		const res = await put(capped);
		expect(res.status).toBe(409);
		expect(await res.json()).toMatchObject({ code: 'below_queue_limit', detail: { floor: 'none' } });
	}
	expect(app.settings.getGlobal().maxProcessesPerSinger).toBe(0);
	expect((await put(0)).status).toBe(200);
});

test('#5458: a global write SQLite refuses leaves the profile unchanged, with no put-back to fail as well', async () => {
	const { app, admin } = install();
	const before = { global: app.settings.getGlobal(), profile: app.settings.getProfile() };
	for (const on of ['INSERT', 'UPDATE'])
		app.db.run(
			sql.raw(
				`CREATE TRIGGER no_global_${on} BEFORE ${on} ON global_settings BEGIN SELECT RAISE(ABORT, 'disk full'); END`
			)
		);
	const res = await rules.PUT(event('/api/admin/rules', admin, 'PUT', { upgrade: false, perSinger: 0 }));
	expect(await answer(res)).toEqual([500, 'internal']);
	expect({ global: app.settings.getGlobal(), profile: app.settings.getProfile() }).toEqual(before);
});

test('#2575: the rules save is all or nothing; a failing profile or global save saves neither and answers 500', async () => {
	const { app, admin } = install();
	const settings = app.settings;
	const before = { global: settings.getGlobal(), profile: settings.getProfile() };
	const failOnce = <K extends 'setProfile' | 'setGlobal'>(name: K) => {
		const real = settings[name].bind(settings) as (input: never) => unknown;
		let failed = false;
		(settings as unknown as Record<K, (input: never) => unknown>)[name] = (input: never) => {
			if (failed) return real(input);
			failed = true;
			throw new Error(`disk full (${name})`);
		};
	};
	const put = () => rules.PUT(event('/api/admin/rules', admin, 'PUT', { upgrade: true, perSinger: 0, maxPhones: 12 }));

	// The profile file can't be written: the global settings were not touched either.
	failOnce('setProfile');
	expect(await answer(await put())).toEqual([500, 'internal']);
	expect({ global: settings.getGlobal(), profile: settings.getProfile() }).toEqual(before);

	// The profile written, then the global save failed: the profile is not kept either.
	failOnce('setGlobal');
	expect(await answer(await put())).toEqual([500, 'internal']);
	expect({ global: settings.getGlobal(), profile: settings.getProfile() }).toEqual(before);

	// With both working, the same request saves both.
	expect((await put()).status).toBe(200);
	expect(settings.getProfile().stems.autoUpgrade).toBe(true);
	expect(settings.getGlobal()).toMatchObject({ maxProcessesPerSinger: 0, maxPhones: 12 });
});

test('#5280: a private IPv4 or .local address this browser used is offered as `here`; loopback, public, single-label and https are not', () => {
	const at = (u: string) => hereOrigin(new URL(u));
	expect(at('http://192.168.1.20:3000/admin')).toBe('http://192.168.1.20:3000');
	expect(at('http://10.0.0.5:8080/admin')).toBe('http://10.0.0.5:8080');
	expect(at('http://encore.local:3000/admin')).toBe('http://encore.local:3000');
	for (const u of [
		'http://127.0.0.1:3000/',
		'http://localhost:3000/',
		'http://169.254.1.2:3000/',
		'http://8.8.8.8:3000/',
		'https://karaoke.example/',
		'http://encore:3000/',
		'http://[::1]:3000/',
		'https://192.168.1.20:3000/',
		'https://encore.local/'
	])
		expect(at(u)).toBeNull();
	expect(hereOrigin(undefined)).toBeNull();
});

test('#5280: with no address, GET offers the request`s host once; saved, it stays `here`, not the proxy', async () => {
	const { app, admin } = install();
	app.settings.setGlobal({ joinOrigin: '' });
	const info = await data<{ joinOrigin: string; options: { origin: string; kind: string }[] }>(
		await network.GET(event('/api/admin/network', admin))
	);
	expect(info.options.filter((o) => o.kind === 'here')).toEqual([{ origin: ORIGIN, kind: 'here' }]);
	// Nothing is saved by itself.
	expect(app.settings.getGlobal().joinOrigin).toBe('');
	const saved = await data<{ joinOrigin: string; options: { origin: string; kind: string }[] }>(
		await network.PUT(event('/api/admin/network', admin, 'PUT', { joinOrigin: ORIGIN }))
	);
	expect(saved.joinOrigin).toBe(ORIGIN);
	expect(saved.options.filter((o) => o.origin === ORIGIN)).toEqual([{ origin: ORIGIN, kind: 'here' }]);
	expect(app.settings.getProxyOrigin()).toBe('');
	// Another browser on loopback still sees the saved one as a choice.
	const other = networkOf(app as unknown as BoxApp, new URL('http://127.0.0.1:3000/admin'));
	expect(other.options).toContainEqual({ origin: ORIGIN, kind: 'here' });
});

test('network: the saved address is offered as the proxy one; PUT answers NetworkInfo; the check is kept as lastCheck', async () => {
	const { app, admin } = install();
	const put = await network.PUT(event('/api/admin/network', admin, 'PUT', { joinOrigin: 'https://karaoke.example' }));
	const info = await data<{ joinOrigin: string; https: boolean; options: { origin: string; kind: string }[] }>(put);
	expect(info.joinOrigin).toBe('https://karaoke.example');
	expect(info.https).toBe(true);
	expect(info.options[0]).toEqual({ origin: 'https://karaoke.example', kind: 'proxy' });
	// Undo is a second PUT with the old address: '' goes back to the default.
	expect((await network.PUT(event('/api/admin/network', admin, 'PUT', { joinOrigin: '' }))).status).toBe(200);
	expect(app.settings.getGlobal().joinOrigin).toBe('');
	// #4899: the proxy address stays a choice once another is picked, so it can be picked again.
	const after = await data<{ options: { origin: string; kind: string }[] }>(
		await network.GET(event('/api/admin/network', admin))
	);
	expect(after.options[0]).toEqual({ origin: 'https://karaoke.example', kind: 'proxy' });
	// DELETE forgets it, but not while it is the join address.
	const gone = await data<{ options: { kind: string }[] }>(
		await network.DELETE(event('/api/admin/network', admin, 'DELETE'))
	);
	expect(gone.options.some((o) => o.kind === 'proxy')).toBe(false);
	await network.PUT(event('/api/admin/network', admin, 'PUT', { joinOrigin: 'https://karaoke.example' }));
	expect((await network.DELETE(event('/api/admin/network', admin, 'DELETE'))).status).toBe(409);

	app.settings.setGlobal({ joinOrigin: 'https://karaoke.example' });
	const seen: string[] = [];
	const ok = await checkNetwork(app as unknown as BoxApp, async (url) => {
		seen.push(url);
		return new Response('{}', { status: 200 });
	});
	expect(seen).toEqual(['https://karaoke.example/health']);
	expect(ok).toEqual({ ok: true, at: new Date(NOW).toISOString() });
	const down = await checkNetwork(app as unknown as BoxApp, async () => {
		throw new TypeError('fetch failed');
	});
	expect(down).toMatchObject({ ok: false, error: 'could not connect' });
	expect(networkOf(app as unknown as BoxApp).lastCheck).toMatchObject({ ok: false, serverOk: false });
});

test('sources: YouTube is ok while a connected worker fetches, named by that worker, with its warning', async () => {
	const { app, admin, online } = install();
	let s = await data<{ checks: { youtube: { ok: boolean }; lyrics: { ok: boolean } }; env: { key: string }[] }>(
		await sourcesRoute(event('/api/admin/sources', admin))
	);
	expect([s.checks.youtube.ok, s.checks.lyrics.ok]).toEqual([false, false]);
	expect(s.env.map((e) => e.key)).toEqual([
		'ENCORE_ANNOTATE',
		'ENCORE_OFFLINE',
		'ENCORE_LRCMUX_URL',
		'ENCORE_LRCLIB_URL'
	]);
	app.savedWorkers.seen({ workerId: 'w1', capabilities: [] } as never, NOW);
	online.push({
		workerId: 'w1',
		capabilities: ['fetch:ytdlp', 'align'],
		warnings: [{ code: 'ytdlp-old', text: 'yt-dlp is out of date' }]
	});
	s = await data(await sourcesRoute(event('/api/admin/sources', admin)));
	expect(s.checks).toMatchObject({
		youtube: { ok: true, by: ['w1'], warning: { worker: 'w1', line: 'yt-dlp is out of date' } },
		lyrics: { ok: true }
	});
});

test('storage: the parts, and Clear space takes only the made files of songs nobody used in 90 days, plus thumbnails', async () => {
	const songs = ['old', 'kept', 'queued', 'recent'].map(song);
	const { admin, entries, lib } = install(songs);
	for (const m of songs) file(m.instrumentalRef!, 1_000);
	file('audio/library/old.flac', 5_000);
	file('derived/thumbs/0123456789abcdef0123456789abcdef.jpg', 200);
	file('meta/old.json', 10);
	lib.get('kept')!.kept = true;
	lib.get('recent')!.lastPlayedAt = NOW - 86_400_000;
	entries.push({ id: 't1', mediaId: 'queued', status: 'queued' });

	const info = await data<{
		parts: { id: string; gb: number; keep: boolean }[];
		clearPreview: { songs: number; bytes: number };
	}>(await storageRoute(event('/api/admin/storage', admin)));
	expect(info.parts.map((p) => [p.id, p.keep])).toEqual([
		['audio', true],
		['derived', false],
		['meta', true],
		['thumbs', false]
	]);
	// Only `old`: `kept` is kept, `queued` is in the line, `recent` was sung yesterday. And the one thumbnail.
	expect(info.clearPreview).toMatchObject({ songs: 1, bytes: 1_200 });

	// Off by more than 10 %: stale, with the fresh figures, and nothing goes.
	const stale = await clearRoute(event('/api/admin/storage/clear', admin, 'POST', { expectBytes: 2_000 }));
	expect([stale.status, await stale.json()]).toEqual([
		409,
		{ ok: false, code: 'stale', retryable: false, detail: { gb: '0', songs: '1', bytes: '1200' } }
	]);
	expect(existsSync(join(root, 'derived/stems/old-instrumental.flac'))).toBe(true);

	const done = await clearRoute(event('/api/admin/storage/clear', admin, 'POST', { expectBytes: 1_200 }));
	expect(await data(done)).toEqual({ clearedBytes: 1_200, skipped: 0 });
	expect(existsSync(join(root, 'derived/stems/old-instrumental.flac'))).toBe(false);
	for (const id of ['kept', 'queued', 'recent'])
		expect(existsSync(join(root, `derived/stems/${id}-instrumental.flac`)), id).toBe(true);
	// The song's own audio and its sidecar stay.
	expect(existsSync(join(root, 'audio/library/old.flac'))).toBe(true);
	expect(existsSync(join(root, 'meta'))).toBe(true);

	const bad = [{}, { expectBytes: -1 }, { expectBytes: 1.5 }, { expectBytes: '1' }, { expectBytes: 1, x: 1 }, 'null'];
	for (const body of bad) {
		const res = await clearRoute(event('/api/admin/storage/clear', admin, 'POST', body));
		expect(res.status, JSON.stringify(body)).toBe(400);
	}
});

test('#4524: Clear space keeps the made files of a song kept after its plan was made', async () => {
	const { app, admin, entries, lib } = install([song('old')]);
	file('derived/stems/old-instrumental.flac', 1_000);
	// The plan reads Keep once, then the loop checks the line for `old`. The host keeps `old` just after the plan.
	let reads = 0;
	Object.defineProperty(app, 'state', {
		get: () => {
			if (++reads === 2) lib.get('old')!.kept = true;
			return { entries };
		}
	});
	const done = await clearRoute(event('/api/admin/storage/clear', admin, 'POST', { expectBytes: 1_000 }));
	expect(await data(done)).toEqual({ clearedBytes: 0, skipped: 1 });
	expect(existsSync(join(root, 'derived/stems/old-instrumental.flac'))).toBe(true);
});
