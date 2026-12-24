// ENC-API-040 (03 D-08): playlist CRUD replaces saved_songs in place. Only ever the caller's own; carried by Keep me,
// gone with Delete me, a guest's swept after 90 days; no pre-made playlist; every /api/me/songs* route gone.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository, DEVICE_COOKIE } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { GUEST_NIGHTS_RETENTION_MS, NightLog } from '$lib/server/nights/repository';
import { sweepGuestNights } from '$lib/server/nights/service';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { createSigner } from '$lib/server/signed-token';
import { playlistItems, playlists } from '$lib/server/db/schema';
import { handle } from '$routes/../hooks.server';
import { GET as listRoute, POST as createRoute } from '$routes/api/me/playlists/+server';
import { GET as getRoute, PATCH as patchRoute, DELETE as deleteRoute } from '$routes/api/me/playlists/[id]/+server';
import { POST as restoreRoute } from '$routes/api/me/playlists/[id]/restore/+server';
import { GET as exportMine } from '$routes/api/me/export/+server';
import { POST as keepPost, DELETE as deleteMe } from '$routes/api/me/keep/+server';
import { EMPTY_SONG_PROFILE, type Media } from '$lib/contract';
import { at } from '$test';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

const song = (id: string, ready = true): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title: `Song ${id}`,
	artist: `Artist ${id}`,
	durationSec: 200,
	stemStatus: ready ? 'ready' : 'queued',
	lyricsStatus: ready ? 'ready' : 'queued',
	instrumentalRef: ready ? `derived/stems/${id}-instrumental.flac` : undefined,
	songProfile: EMPTY_SONG_PROFILE
});

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-test'),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		workerHub: { canMake: () => true },
		mediaById: new Map<string, Media>([
			['m1', song('m1')],
			['m2', song('m2', false)],
			['m3', song('m3')],
			['m4', song('m4')]
		]),
		pendingDeletes: new PendingDeletes(() => {}),
		// Songs whose making failed (`jobs.songFailed`).
		failed: new Set<string>(),
		jobs: { songFailed: (id: string) => app.failed.has(id) },
		publish: () => {},
		outbox: quietOutbox(),
		clock: T0,
		now: (): number => app.clock
	};
	// The signer reads the test's clock, so a restore window can be waited out.
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = { ...app, signer: createSigner(undefined, app.now) };
	return app;
}
type App = ReturnType<typeof installApp>;
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

function phone(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		values,
		cookies: {
			get: (n: string) => values.get(n),
			set: (n: string, v: string) => void values.set(n, v),
			delete: (n: string) => void values.delete(n)
		}
	};
}
type Phone = ReturnType<typeof phone>;

function event(path: string, method: string, p: Phone, params: Record<string, string> = {}, body?: unknown) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	return routeEvent({ request, url, cookies: p.cookies, route: { id: path }, locals: {}, params }) as never;
}

function guest(app: App, name: string) {
	const s = app.singers.create(name, 1, app.now(), app.activeRoomId);
	return { singer: s, p: phone({ [SESSION_COOKIE]: s.sessionToken }) };
}

type Json = { ok: boolean; code?: string; retryable?: boolean; data?: any };
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const list = (p: Phone, q = '') => listRoute(event(`/api/me/playlists${q}`, 'GET', p));
const create = (p: Phone, name: unknown) => createRoute(event('/api/me/playlists', 'POST', p, {}, { name }));
const get = (p: Phone, id: string) => getRoute(event(`/api/me/playlists/${id}`, 'GET', p, { id }));
const rename = (p: Phone, id: string, b: unknown) =>
	patchRoute(event(`/api/me/playlists/${id}`, 'PATCH', p, { id }, b));
const remove = (p: Phone, id: string) => deleteRoute(event(`/api/me/playlists/${id}`, 'DELETE', p, { id }));
const restore = (p: Phone, id: string, b: unknown) =>
	restoreRoute(event(`/api/me/playlists/${id}/restore`, 'POST', p, { id }, b));
const made = async (p: Phone, name = 'Belters') => (await body(await create(p, name))).data as { id: string };

function addItem(app: App, playlistId: string, mediaId: string, position: number) {
	const m = app.mediaById.get(mediaId)!;
	app.db
		.insert(playlistItems)
		.values({
			id: `i-${playlistId}-${mediaId}`,
			playlistId,
			mediaRefSource: m.source,
			mediaRef: m.sourceRef,
			title: m.title,
			artist: m.artist ?? null,
			position,
			addedAt: T0
		})
		.run();
}

test('D-11: a song whose making failed reads cant in a playlist; one still to make reads prep', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	const { id } = await made(p);
	app.mediaById.set('m5', song('m5', false));
	app.failed.add('m5');
	for (const [i, m] of ['m1', 'm2', 'm5'].entries()) addItem(app, id, m, i);
	const states = (d: { items: { state: string }[] }) => d.items.map((i) => i.state);
	expect(states((await body(await get(p, id))).data)).toEqual(['ready', 'prep', 'cant']);
	app.failed.add('m2');
	expect(states((await body(await get(p, id))).data)).toEqual(['ready', 'cant', 'cant']);
});

test("#4544: another singer's waiting Surprise reads as gone in a playlist, naming no id; its singer still sees it", async () => {
	const app = installApp();
	const ana = guest(app, 'Ana');
	const theo = guest(app, 'Theo');
	const hers = await made(ana.p);
	const his = await made(theo.p);
	for (const [i, m] of ['m1', 'm3'].entries()) addItem(app, hers.id, m, i);
	addItem(app, his.id, 'm1', 0);
	const turn = { id: 'e-1', singerId: theo.singer.id, mediaId: 'm1', status: 'queued', surprise: true, addedAt: T0 };
	app.state.hydrate([turn as never], null);

	const mine = (await body(await get(ana.p, hers.id))).data as { items: { songId: string }[]; readyCount: number };
	expect(mine.items.map((i) => i.songId)).toEqual(['', 'm3']);
	expect(mine.readyCount).toBe(1);
	expect(((await body(await list(ana.p))).data as { readyCount: number }[])[0]!.readyCount).toBe(1);

	const own = (await body(await get(theo.p, his.id))).data as { items: { songId: string; state: string }[] };
	expect(own.items).toMatchObject([{ songId: 'm1', state: 'ready' }]);
});

test('D-08: no playlist is pre-made, and saved_songs no longer exists in the schema', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	expect(await body(await list(p))).toEqual({ ok: true, data: [] });
	const tables = (app.db as unknown as { $client: { query(s: string): { all(): { name: string }[] } } }).$client
		.query("SELECT name FROM sqlite_master WHERE type = 'table'")
		.all()
		.map((t) => t.name);
	expect(tables).toContain('playlists');
	expect(tables).toContain('playlist_items');
	expect(tables).not.toContain('saved_songs');
});

test('D-08: every saved-songs /api/me/songs* route is gone (route walk)', () => {
	const walk = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
		);
	const routes = walk(at('src/routes')).map((f) => f.slice(at('src/routes').length).replaceAll('\\', '/'));
	// NEW-05 took the path back for Sung before and its saved key and guide; nothing else is under it.
	expect(routes.filter((r) => r.startsWith('/api/me/songs')).sort()).toEqual([
		'/api/me/songs/+server.ts',
		'/api/me/songs/[mediaId]/prefs/+server.ts'
	]);
	expect(routes).toContain('/api/me/playlists/+server.ts');
});

test('not_joined 401 without a cookie or with a forged one, on every route', async () => {
	installApp();
	for (const p of [phone(), phone({ [SESSION_COOKIE]: 'forged' })])
		for (const res of [
			await list(p),
			await create(p, 'A'),
			await get(p, 'x'),
			await rename(p, 'x', { name: 'B' }),
			await remove(p, 'x'),
			await restore(p, 'x', { undo: 'y' })
		]) {
			expect(res.status).toBe(401);
			expect(await body(res)).toEqual({ ok: false, code: 'not_joined', retryable: false });
		}
});

test('a name is 1-24 UTF-16 code units after trimming; anything else, or a malformed body, is bad_request', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	const okName = await body(await create(p, '  Belters  '));
	expect(okName.data).toMatchObject({ name: 'Belters', count: 0, readyCount: 0, preview: [] });
	expect((await create(p, 'x'.repeat(24))).status).toBe(200);
	// 12 emoji are 24 code units; 13 are 26.
	expect((await create(p, '😀'.repeat(12))).status).toBe(200);
	// Past the write cap's refill, so each refusal below is the name's, not the cap's.
	const refill = () => void (app.clock += 60_000);
	refill();
	for (const bad of ['', '   ', 'x'.repeat(25), '😀'.repeat(13), 7, null, undefined, ['A']]) {
		const res = await create(p, bad);
		expect(res.status).toBe(400);
		expect(await body(res)).toEqual({ ok: false, code: 'bad_request', retryable: false });
	}
	refill();
	const malformed = await createRoute(event('/api/me/playlists', 'POST', p, {}, '{not json'));
	expect(malformed.status).toBe(400);
	const { id } = okName.data;
	expect((await rename(p, id, { name: '' })).status).toBe(400);
	expect((await rename(p, id, { name: 'y'.repeat(25) })).status).toBe(400);
	expect((await restore(p, id, {})).status).toBe(400);
});

test("a playlist is the caller's own: another guest gets not_found for it, and the owner gets it", async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const ana = guest(app, 'Ana');
	const { id } = await made(theo.p);
	await made(ana.p, 'Ana list');
	expect((await body(await list(ana.p))).data.map((s: { name: string }) => s.name)).toEqual(['Ana list']);
	for (const res of [await get(ana.p, id), await rename(ana.p, id, { name: 'Mine' }), await remove(ana.p, id)]) {
		expect(res.status).toBe(404);
		expect(await body(res)).toEqual({ ok: false, code: 'not_found', retryable: false });
	}
	expect((await get(theo.p, 'no-such-id')).status).toBe(404);
	expect((await body(await get(theo.p, id))).data).toMatchObject({ id, name: 'Belters', items: [], songs: [] });
	const renamed = await body(await rename(theo.p, id, { name: ' Duets ' }));
	expect(renamed.data).toMatchObject({ id, name: 'Duets' });
	expect((await body(await rename(theo.p, id, {}))).data).toMatchObject({ name: 'Duets' });
});

test('a summary counts its items, the ready ones, previews the first 3 and keeps a gone song as gone', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	const { id } = await made(p);
	['m1', 'm2', 'm3', 'm4'].forEach((m, i) => addItem(app, id, m, i));
	app.mediaById.delete('m4');
	const [summary] = (await body(await list(p))).data;
	expect(summary).toMatchObject({ id, count: 4, readyCount: 2 });
	expect(summary.preview.map((s: { id: string }) => s.id)).toEqual(['m1', 'm2', 'm3']);
	const full = (await body(await get(p, id))).data;
	expect(full.items.at(-1)).toMatchObject({ gone: { title: 'Song m4', artist: 'Artist m4' }, state: 'cant' });
	expect(full.songs.map((s: { id: string }) => s.id)).toEqual(['m1', 'm2', 'm3']);
	const withSong = (await body(await list(p, '?songId=m3'))).data[0];
	expect(withSong.containsItemId).toBe(`i-${id}-m3`);
	expect((await body(await list(p, '?songId=m9'))).data[0].containsItemId).toBeUndefined();
});

test('delete then restore within 10 s brings it back with its items; after, undo_expired', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	const { id } = await made(p);
	addItem(app, id, 'm1', 0);
	const del = await body(await remove(p, id));
	expect(del.data.undo).toEqual(expect.any(String));
	expect((await get(p, id)).status).toBe(404);
	app.clock += 9_000;
	const back = await restore(p, id, { undo: del.data.undo });
	expect(back.status).toBe(200);
	expect((await body(await get(p, id))).data).toMatchObject({ id, count: 1 });

	const again = await body(await remove(p, id));
	app.clock += 10_000;
	const late = await restore(p, id, { undo: again.data.undo });
	expect(late.status).toBe(410);
	expect(await body(late)).toEqual({ ok: false, code: 'undo_expired', retryable: false });
	expect((await get(p, id)).status).toBe(404);
});

test('a used, forged, foreign or other-playlist token is undo_expired, and a foreign try does not spend it', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const ana = guest(app, 'Ana');
	const a = await made(theo.p, 'A');
	const b = await made(theo.p, 'B');
	const { undo } = (await body(await remove(theo.p, a.id))).data;
	await remove(theo.p, b.id);
	expect((await restore(ana.p, a.id, { undo })).status).toBe(410);
	expect((await restore(theo.p, b.id, { undo })).status).toBe(410);
	const [head, sig] = undo.split('.');
	// Change the first char: all 6 of its bits are data; the last char's low bits are padding and may decode the same.
	const forged = `${head}.${sig[0] === 'A' ? 'B' : 'A'}${sig.slice(1)}`;
	expect((await restore(theo.p, a.id, { undo: forged })).status).toBe(410);
	expect(
		(await restore(theo.p, a.id, { undo: createSigner().sign('playlist.restore', { id: a.id }, 10_000) })).status
	).toBe(410);
	expect((await restore(theo.p, a.id, { undo })).status).toBe(200);
	expect((await restore(theo.p, a.id, { undo })).status).toBe(410);
});

test('writes past 10 a minute per singer are rate_limited, with Retry-After; reads are not capped', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	for (let i = 0; i < 10; i++) expect((await create(p, `L${i}`)).status).toBe(200);
	const res = await create(p, 'one too many');
	expect(res.status).toBe(429);
	expect(res.headers.get('retry-after')).toBe('6');
	expect(await body(res)).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	expect((await list(p)).status).toBe(200);
});

test('a failure inside is internal 500 with no detail', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	app.playlists.listFor = () => {
		throw new Error('disk on fire at /data/encore.db');
	};
	const res = await list(p);
	expect(res.status).toBe(500);
	const text = await res.text();
	expect(JSON.parse(text)).toEqual({ ok: false, code: 'internal', retryable: true });
	expect(text).not.toContain('disk');
});

test('Keep me takes the playlists to the person, the device-less cookie does not reach them, Delete me removes them', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	const { id } = await made(p);
	addItem(app, id, 'm1', 0);
	// Keep me is offered at any time now (D-34), before any song.
	expect((await keepPost(event('/api/me/keep', 'POST', p))).status).toBe(200);
	const personId = app.singers.bySessionToken(p.values.get(SESSION_COOKIE))!.personId!;
	expect(app.db.select().from(playlists).all()).toEqual([expect.objectContaining({ id, singerId: null, personId })]);
	// The next night, a day later.
	app.clock += 86_400_000;
	const later = app.singers.create('Theo', 1, app.now(), app.activeRoomId, personId);
	const laterPhone = phone({ [SESSION_COOKIE]: later.sessionToken, [DEVICE_COOKIE]: p.values.get(DEVICE_COOKIE)! });
	expect((await body(await list(laterPhone))).data.map((s: { id: string }) => s.id)).toEqual([id]);
	expect((await body(await list(phone({ [SESSION_COOKIE]: later.sessionToken })))).data).toEqual([]);
	const { id: tonight } = await made(laterPhone, 'Tonight');
	expect((await deleteMe(event('/api/me/keep', 'DELETE', laterPhone))).status).toBe(200);
	// D-34: last night's playlist goes with the person; tonight's goes back to tonight's singer, so the night keeps
	// working.
	expect(app.db.select().from(playlists).all()).toEqual([
		expect.objectContaining({ id: tonight, singerId: later.id, personId: null })
	]);
	expect(app.db.select().from(playlistItems).all()).toEqual([]);
});

test("the daily sweep deletes a guest's playlists after 90 days unused and keeps a kept person's", async () => {
	const app = installApp();
	const idle = guest(app, 'Idle');
	const active = guest(app, 'Active');
	seedRows(app.db, { people: ['person-1'] });
	app.playlists.create({ singerId: 'x', personId: 'person-1' }, 'Kept', app.now());
	const gone = await made(idle.p);
	addItem(app, gone.id, 'm1', 0);
	await made(active.p);
	app.clock += GUEST_NIGHTS_RETENTION_MS + 1;
	app.singers.markSang(active.singer.id, app.now());
	sweepGuestNights(app as never);
	const owners = app.db
		.select()
		.from(playlists)
		.all()
		.map((r) => r.personId ?? r.singerId)
		.sort();
	expect(owners).toEqual([active.singer.id, 'person-1'].sort());
	expect(app.db.select().from(playlistItems).all()).toEqual([]);
});

test('an add counts as use for eviction', () => {
	const app = installApp();
	const l = app.playlists.create({ singerId: guest(app, 'Sam').singer.id, personId: null }, 'L', T0);
	addItem(app, l.id, 'm1', 0);
	expect(app.playlists.lastAddedByOrigin().get('youtube\u0000ref-m1')).toBe(T0);
});

test('the export holds the caller’s playlists and no internal id', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const ana = guest(app, 'Ana');
	const { id } = await made(theo.p, 'Belters');
	addItem(app, id, 'm1', 0);
	await made(ana.p, 'Ana only');
	const text = await (await exportMine(event('/api/me/export', 'GET', theo.p))).text();
	const data = JSON.parse(text);
	expect(data.playlists).toEqual([
		{ name: 'Belters', createdAt: T0, songs: [expect.objectContaining({ title: 'Song m1', sourceRef: 'ref-m1' })] }
	]);
	expect(text).not.toContain(id);
	expect(text).not.toContain('Ana only');
});

test('writes from another site are refused before the route runs', async () => {
	const app = installApp();
	const { p } = guest(app, 'Theo');
	for (const [method, path] of [
		['POST', '/api/me/playlists'],
		['PATCH', '/api/me/playlists/x'],
		['DELETE', '/api/me/playlists/x'],
		['POST', '/api/me/playlists/x/restore']
	] as const) {
		const url = new URL(path, ORIGIN);
		const request = new Request(url, { method, headers: { host: '192.168.1.20:3000', origin: 'http://evil.example' } });
		const res = await handle({
			event: { request, url, cookies: p.cookies, route: { id: path }, locals: {} } as never,
			resolve: () => new Response('reached the route')
		});
		expect(res.status).toBe(403);
	}
	expect(app.db.select().from(playlists).all()).toEqual([]);
});
