// D-49 over HTTP: search marks banned songs in place, Surprise never picks one, the admin endpoints (A-26) and the
// phone's headline pool, each with its errors.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { Crates } from '$lib/server/crates/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { ADMIN_COOKIE, HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { BanList } from '$lib/server/banned';
import { surprise as pick } from '$lib/server/songs/catalog';
import { handle } from '$routes/../hooks.server';
import { GET as search } from '$routes/api/songs/search/+server';
import { GET as phrasesForPhone } from '$routes/api/songs/shame-phrases/+server';
import { GET as listBans, POST as addBan } from '$routes/api/admin/banned-songs/+server';
import { DELETE as removeBan } from '$routes/api/admin/banned-songs/[key]/+server';
import { PUT as putBuiltin } from '$routes/api/admin/banned-songs/builtin/+server';
import { PUT as putPhrases } from '$routes/api/admin/shame-phrases/+server';
import { POST as resetPhrases } from '$routes/api/admin/shame-phrases/reset/+server';
import { routeEvent } from '../../server/http/route-event';
import {
	BUILTIN_BAN,
	DEFAULT_SHAME_PHRASES,
	EMPTY_SONG_PROFILE,
	type Media,
	type SearchLibraryResult
} from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;
const KEY = 'correct-horse-battery-staple-admin-door';

const media = (id: string, title: string, artist: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title,
	artist,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

const LIBRARY = [
	media('valerie', 'Valerie', 'Amy Winehouse'),
	media('valerie-live', 'Valerie (Live at the BBC)', 'Amy Winehouse'),
	media('caroline', 'Sweet Caroline', 'Neil Diamond'),
	media('caroline-live', 'Sweet Caroline (Live at the Greek)', 'Neil Diamond'),
	media('quo', 'Caroline', 'Status Quo'),
	media('wonderwall', 'Wonderwall', 'Oasis')
];

function installApp(songs: Media[] = LIBRARY) {
	const db = migratedDb();
	const room = new RoomRepository(db).ensureActive(T0);
	const settings = new SettingsRepository(db);
	const app = {
		db,
		activeRoomId: room.id,
		settings,
		bans: new BanList(settings),
		hostKey: new HostKey(new KeySessions(db), KEY),
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playLog: new PlayLog(db),
		playlists: new Playlists(db),
		crates: new Crates(db),
		searchLog: new SearchLog(db),
		presence: new PresenceTracker(),
		mediaById: new Map(songs.map((m) => [m.id, m])),
		pendingDeletes: new Set<string>(),
		state: { entries: [] as { id: string; singerId: string; mediaId: string; status: string }[] },
		workerHub: { canMake: () => true },
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
type App = ReturnType<typeof installApp>;
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

type Jar = { get: (n: string) => string | undefined; set: () => void; delete: () => void };
const jar = (values: Record<string, string> = {}): Jar => ({ get: (n) => values[n], set: () => {}, delete: () => {} });
const guest = (app: App, name = 'Theo') =>
	jar({ [SESSION_COOKIE]: app.singers.create(name, 1, T0, app.activeRoomId).sessionToken });
const admin = (app: App) => jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) });

function event(cookies: Jar, path: string, method = 'GET', body?: unknown, route = path, params = {}) {
	const url = new URL(path, 'http://192.168.1.20:3000');
	const headers: Record<string, string> = { host: url.host };
	if (body !== undefined) headers['content-type'] = 'application/json';
	const request = new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
	return routeEvent({
		request,
		url,
		cookies,
		params,
		getClientAddress: () => '10.1.0.9',
		route: { id: route },
		locals: {}
	}) as never;
}
const json = async (r: Response) => (await r.json()) as { ok: boolean; code?: string; detail?: object; data?: any };
const find = (who: Jar, q: string) => search(event(who, `/api/songs/search?q=${encodeURIComponent(q)}&part=library`));

// ---- search --------------------------------------------------------------------------------------------------------

test('a non-banned search is byte-identical with the default bans and after every custom ban is removed', async () => {
	const app = installApp();
	const me = guest(app);
	const before = await (await find(me, 'valer')).text();
	expect(before).not.toContain('banned');
	app.bans.add('Wonderwall', 'Oasis', T0);
	app.bans.add('Valerie (Live)', 'The Zutons', T0);
	expect(await (await find(me, 'valer')).text()).toBe(before);
	app.bans.remove('wonderwall|oasis');
	app.bans.remove('valerie|the zutons');
	expect(await (await find(me, 'valer')).text()).toBe(before);
});

test('?q=sweet caroline marks both takes builtin, leaves Status Quo alone; Wonderwall is custom; order and total stay', async () => {
	const app = installApp();
	const me = guest(app);
	const plain = installApp();
	const unbannedOrder = ((await json(await find(guest(plain), 'caroline'))).data as SearchLibraryResult).ready.map(
		(s) => s.id
	);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const r = (await json(await find(me, 'caroline'))).data as SearchLibraryResult;
	expect(r.total).toBe(3);
	expect(r.ready.map((s) => s.id)).toEqual(unbannedOrder);
	const by = new Map(r.ready.map((s) => [s.id, s]));
	expect(by.get('caroline')).toMatchObject({ banned: true, shame: 'builtin' });
	expect(by.get('caroline-live')).toMatchObject({ banned: true, shame: 'builtin' });
	expect(by.get('quo')).not.toHaveProperty('banned');
	app.bans.add('Wonderwall', 'Oasis', T0);
	const w = (await json(await find(me, 'wonderwall'))).data as SearchLibraryResult;
	expect(w).toMatchObject({ total: 1, ready: [{ id: 'wonderwall', banned: true, shame: 'custom' }] });
});

// ---- Surprise ------------------------------------------------------------------------------------------------------

test('Surprise skips banned songs: 1000 seeded picks never return Sweet Caroline; only banned ones left is none', () => {
	const app = installApp([
		media('a', 'Halo', 'Beyonce'),
		media('b', 'Valerie', 'Amy Winehouse'),
		media('c', 'Mr. Brightside', 'The Killers'),
		media('caroline', 'Sweet Caroline', 'Neil Diamond')
	]);
	const caller = { singerId: 'theo', owner: { singerId: 'theo', personId: null } };
	let s = 42;
	const seeded = () => ((s = (s * 1_103_515_245 + 12_345) % 2 ** 31), s / 2 ** 31);
	const picks = new Set<string>();
	for (let i = 0; i < 1000; i++) picks.add(pick(app as never, caller as never, null, seeded)!.id);
	expect([...picks].sort()).toEqual(['a', 'b', 'c']);
	app.bans.add('Halo', 'Beyonce', T0);
	// Fewer than 3 unbanned qualify: the usual "library too small".
	expect(pick(app as never, caller as never, null, seeded)).toBeNull();
});

// ---- admin ---------------------------------------------------------------------------------------------------------

const BANS = '/api/admin/banned-songs';

test('GET lists the built-in row first and the admin bans newest first; POST by mediaId or by title and artist', async () => {
	const app = installApp();
	const a = admin(app);
	const empty = await json(await listBans(event(a, BANS)));
	expect(empty).toMatchObject({
		ok: true,
		data: {
			builtin: { key: BUILTIN_BAN.key, builtin: true, addedAt: null },
			songs: [],
			phrases: [...DEFAULT_SHAME_PHRASES]
		}
	});
	const byMedia = await json(await addBan(event(a, BANS, 'POST', { mediaId: 'wonderwall' })));
	expect(byMedia).toMatchObject({
		ok: true,
		data: { song: { key: 'wonderwall|oasis', title: 'Wonderwall', artist: 'Oasis', builtin: false } }
	});
	const res = await addBan(event(a, BANS, 'POST', { title: 'Mr. Brightside', artist: 'The Killers' }));
	expect(((await res.json()) as { rev: number }).rev).toBe(app.bans.rev);
	const list = (await json(await listBans(event(a, BANS)))).data.songs.map((b: { key: string }) => b.key);
	expect(list).toEqual(['mr brightside|the killers', 'wonderwall|oasis']);
});

test('a library song with no artist bans by mediaId (it said "Couldn\'t save"); only that title with no artist is marked', async () => {
	const app = installApp([...LIBRARY, media('raw', 'sweet-caroline', ''), media('quo-raw', 'Caroline', '')]);
	const a = admin(app);
	const res = await addBan(event(a, BANS, 'POST', { mediaId: 'raw' }));
	expect(res.status).toBe(200);
	expect(await json(res)).toMatchObject({
		data: { song: { key: 'sweet caroline|', title: 'sweet-caroline', artist: '' } }
	});
	const marks = (await json(await find(guest(app), 'caroline'))).data as SearchLibraryResult;
	const shame = Object.fromEntries([...marks.ready, ...marks.cant].map((s) => [s.id, s.shame ?? null]));
	// Neil Diamond's is still the built-in ban; the no-artist "Caroline" and Status Quo's are not banned.
	expect(shame).toMatchObject({ raw: 'custom', caroline: 'builtin', quo: null, 'quo-raw': null });
	expect(await json(await addBan(event(a, BANS, 'POST', { title: 'Sweet Caroline', artist: '' })))).toMatchObject({
		code: 'duplicate'
	});
});

test('a ban is cleaned as a library rename is: no control characters, one space; no length cap, so Undo works (#4748)', async () => {
	const app = installApp();
	const a = admin(app);
	const post = async (body: unknown) => {
		const r = await addBan(event(a, BANS, 'POST', body));
		return { status: r.status, ...(await json(r)) };
	};
	expect(await post({ title: 'Mr.\u0000 Bright\u001bside\n', artist: ' The \u007fKillers  ' })).toMatchObject({
		status: 200,
		data: { song: { title: 'Mr. Brightside', artist: 'The Killers' } }
	});
	expect(app.bans.admin().songs[0]).toMatchObject({ title: 'Mr. Brightside', artist: 'The Killers' });
	// A long library title bans by mediaId, and Undo after removing it re-sends the title and artist, which still work.
	const long = installApp([...LIBRARY, media('long', 'z'.repeat(150), 'Band')]);
	const la = admin(long);
	expect((await addBan(event(la, BANS, 'POST', { mediaId: 'long' }))).status).toBe(200);
	const [banned] = long.bans.admin().songs;
	expect(long.bans.remove(banned!.key).ok).toBe(true);
	const undo = await addBan(event(la, BANS, 'POST', { title: banned!.title, artist: banned!.artist }));
	expect(undo.status).toBe(200);
});

test('admin errors: bad_request, not_found, duplicate (detail.builtin), forbidden for the built-in one', async () => {
	const app = installApp();
	const a = admin(app);
	const post = async (body: unknown) => {
		const r = await addBan(event(a, BANS, 'POST', body));
		return { status: r.status, ...(await json(r)) };
	};
	expect(await post({})).toMatchObject({ status: 400, code: 'bad_request' });
	expect(await post({ title: 'Halo' })).toMatchObject({ status: 400, code: 'bad_request' });
	expect(await post({ title: '!!!', artist: 'Band' })).toMatchObject({ status: 400, code: 'bad_request' });
	expect(await post({ title: '', artist: '' })).toMatchObject({ status: 400, code: 'bad_request' });
	expect(await post({ mediaId: 'nope' })).toMatchObject({ status: 404, code: 'not_found' });
	expect(await post({ mediaId: 'caroline' })).toMatchObject({
		status: 409,
		code: 'duplicate',
		detail: { builtin: 'true' }
	});
	expect((await post({ mediaId: 'wonderwall' })).status).toBe(200);
	expect(await post({ title: 'WONDERWALL', artist: 'oasis' })).toMatchObject({ status: 409, code: 'duplicate' });
	const del = async (key: string) => {
		const path = `${BANS}/${encodeURIComponent(key)}`;
		const r = await removeBan(event(a, path, 'DELETE', undefined, `${BANS}/[key]`, { key }));
		return { status: r.status, ...(await json(r)) };
	};
	expect(`${BANS}/${encodeURIComponent(BUILTIN_BAN.key)}`).toBe(`${BANS}/sweet%20caroline%7Cneil%20diamond`);
	expect(await del(BUILTIN_BAN.key)).toMatchObject({ status: 403, code: 'forbidden' });
	expect(await del('halo|beyonce')).toMatchObject({ status: 404, code: 'not_found' });
	expect(await del('wonderwall|oasis')).toMatchObject({ status: 200, data: { song: { key: 'wonderwall|oasis' } } });
});

test('#3583 builtin: off by default; on, search and Surprise treat Sweet Caroline like any song; off bans it again', async () => {
	const app = installApp([
		media('a', 'Halo', 'Beyonce'),
		media('b', 'Valerie', 'Amy Winehouse'),
		media('caroline', 'Sweet Caroline', 'Neil Diamond')
	]);
	const a = admin(app);
	const me = guest(app);
	const put = async (body: unknown) => {
		const r = await putBuiltin(event(a, `${BANS}/builtin`, 'PUT', body));
		return { status: r.status, ...(await json(r)) };
	};
	const sweet = async () => ((await json(await find(me, 'sweet caroline'))).data as SearchLibraryResult).ready[0];
	const caller = { singerId: 'theo', owner: { singerId: 'theo', personId: null } };
	let s = 7;
	const seeded = () => ((s = (s * 1_103_515_245 + 12_345) % 2 ** 31), s / 2 ** 31);

	expect((await json(await listBans(event(a, BANS)))).data.builtinAllowed).toBe(false);
	expect(await sweet()).toMatchObject({ banned: true, shame: 'builtin' });
	expect(pick(app as never, caller as never, null, seeded)).toBeNull();

	expect(await put({ allowed: true })).toMatchObject({ status: 200, data: { allowed: true } });
	expect((await json(await listBans(event(a, BANS)))).data.builtinAllowed).toBe(true);
	expect(await sweet()).not.toHaveProperty('banned');
	expect(app.bans.shameOf({ title: 'Sweet Caroline (Live)', artist: 'Neil Diamond' })).toBeNull();
	expect(pick(app as never, caller as never, null, seeded)).not.toBeNull();
	// It survives a restart: a fresh list reads the row.
	expect(new BanList(app.settings).builtinAllowed()).toBe(true);

	// A-26's search Ban on it, let through, bans it again.
	expect(await json(await addBan(event(a, BANS, 'POST', { mediaId: 'caroline' })))).toMatchObject({
		ok: true,
		data: { song: { key: BUILTIN_BAN.key, builtin: true } }
	});
	expect(app.bans.builtinAllowed()).toBe(false);
	expect(await put({ allowed: true })).toMatchObject({ status: 200 });
	expect(await put({ allowed: false })).toMatchObject({ status: 200, data: { allowed: false } });
	expect(await sweet()).toMatchObject({ banned: true, shame: 'builtin' });
	expect(new BanList(app.settings).builtinAllowed()).toBe(false);
	for (const body of [{}, { allowed: 'yes' }, { allowed: 1 }])
		expect(await put(body)).toMatchObject({ status: 400, code: 'bad_request' });
});

test('PUT phrases cleans the list and refuses 0 or 51+ lines or a line over 60 (detail.index); reset gives the 8', async () => {
	const app = installApp();
	const a = admin(app);
	const put = async (phrases: unknown) => {
		const r = await putPhrases(event(a, '/api/admin/shame-phrases', 'PUT', { phrases }));
		return { status: r.status, ...(await json(r)) };
	};
	expect(await put([' Really? ', 'Really?', '', 'No.'])).toMatchObject({
		status: 200,
		data: { phrases: ['Really?', 'No.'] }
	});
	expect(await put([])).toMatchObject({ status: 400, code: 'bad_request' });
	expect(await put(Array.from({ length: 51 }, (_, i) => `${i}`))).toMatchObject({ status: 400, detail: { max: '50' } });
	expect(await put(['ok', 'x'.repeat(61)])).toMatchObject({ status: 400, detail: { index: '1' } });
	const reset = await json(await resetPhrases(event(a, '/api/admin/shame-phrases/reset', 'POST')));
	expect(reset).toMatchObject({ ok: true, data: { phrases: [...DEFAULT_SHAME_PHRASES] } });
	expect(reset.data.phrases).toHaveLength(8);
});

test('without a session every D-49 admin endpoint is 401 not_joined; a guest or the room host gets 403 admin_only', async () => {
	const app = installApp();
	const calls: [string, string, string][] = [
		[BANS, 'GET', BANS],
		[BANS, 'POST', BANS],
		[`${BANS}/wonderwall%7Coasis`, 'DELETE', `${BANS}/[key]`],
		[`${BANS}/builtin`, 'PUT', `${BANS}/builtin`],
		['/api/admin/shame-phrases', 'PUT', '/api/admin/shame-phrases'],
		['/api/admin/shame-phrases/reset', 'POST', '/api/admin/shame-phrases/reset']
	];
	for (const [who, cookies, status, code] of [
		['nobody', jar(), 401, 'not_joined'],
		['guest', guest(app), 403, 'admin_only']
	] as const)
		for (const [path, method, route] of calls) {
			let ran = false;
			const resolve = async () => ((ran = true), new Response('ran'));
			const r = await handle({
				event: event(cookies, path, method, method === 'GET' ? undefined : {}, route),
				resolve
			} as never);
			expect(r.status, `${who} ${method} ${path}`).toBe(status);
			expect((await r.json()) as unknown).toEqual({ ok: false, code, retryable: false });
			expect(ran).toBe(false);
		}
	// Its own handler checks too, behind the hook.
	expect((await listBans(event(guest(app, 'Ana'), BANS))).status).toBe(403);
});

test('GET /api/songs/shame-phrases is joined only and answers the pool', async () => {
	const app = installApp();
	expect((await phrasesForPhone(event(jar(), '/api/songs/shame-phrases'))).status).toBe(401);
	expect(await json(await phrasesForPhone(event(guest(app), '/api/songs/shame-phrases')))).toEqual({
		ok: true,
		data: { phrases: [...DEFAULT_SHAME_PHRASES] }
	});
	app.bans.setPhrases(['We need to talk.']);
	expect((await json(await phrasesForPhone(event(guest(app, 'Ana'), '/api/songs/shame-phrases')))).data).toEqual({
		phrases: ['We need to talk.']
	});
});
