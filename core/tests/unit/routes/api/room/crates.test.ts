// ENC-API-045 (03 D-09): crates belong to the box, per room. Discover lists only visible crates with 3+ ready songs;
// every write is canRoom('crates'); delete has a 10 s Undo; items are added, moved and removed one at a time.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { Crates } from '$lib/server/crates/repository';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { createSigner } from '$lib/server/signed-token';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { routeEvent } from '../../../server/http/route-event';
import { GET as listRoute, POST as createRoute } from '$routes/api/room/crates/+server';
import { GET as getRoute, PATCH as patchRoute, DELETE as deleteRoute } from '$routes/api/room/crates/[id]/+server';
import { PUT as itemsRoute } from '$routes/api/room/crates/[id]/items/+server';
import { POST as restoreRoute } from '$routes/api/room/crates/[id]/restore/+server';
import { GET as suggestionsRoute } from '$routes/api/room/crates/suggestions/+server';
import { PUT as featureRoute } from '$routes/api/room/featured-crate/+server';
import { PUT as shelfRoute } from '$routes/api/room/featured-shelf/+server';
import { featureForPhase, unfeatureIf } from '$lib/server/crates/featured';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { EMPTY_SONG_PROFILE, type Media, type Phase, type PlaybackState, type RoomNotice } from '$lib/contract';
import { factsFor, nothingSung, WARMUP } from '../../../server/realtime/room-facts';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title: `Song ${id}`,
	artist: `Artist ${id}`,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

function installApp() {
	const db = seedRows(migratedDb(), { media: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'] });
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const notices: RoomNotice[] = [];
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		nights: { closedAt: () => null },
		singers: new SingerRepository(db),
		crates: new Crates(db),
		playLog: new PlayLog(db),
		mediaById: new Map<string, Media>(['m1', 'm2', 'm3', 'm4'].map((id) => [id, song(id)])),
		// Songs whose making failed (`jobs.songFailed`).
		failed: new Set<string>(),
		jobs: { songFailed: (id: string) => app.failed.has(id) },
		// Can anything make songs (`WorkerHub.canMake`)? A test turns it off for D-12.
		maker: true,
		workerHub: { canMake: () => app.maker },
		pendingDeletes: new PendingDeletes(() => {}),
		state: { entries: [] as Record<string, unknown>[] },
		outbox: { ...quietOutbox(), roomChanged: (...n: RoomNotice[]) => void notices.push(...n) },
		notices,
		// The night's phase, as `realtime/phases.ts` reports it; a test moves it by hand.
		phase: 'peak' as Phase,
		phases: { view: () => ({ phase: app.phase }) },
		clock: T0,
		now: (): number => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = { ...app, signer: createSigner(undefined, app.now) };
	return app;
}
type App = ReturnType<typeof installApp>;
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

type Jar = { get: (n: string) => string | undefined };
const jar = (token?: string): Jar => ({ get: (n) => (n === SESSION_COOKIE ? token : undefined) });

function event(path: string, method: string, cookies: Jar, params: Record<string, string> = {}, body?: unknown) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({ request, url, cookies, route: { id: path }, params }) as never;
}

function person(app: App, name: string): Jar {
	return jar(app.singers.create(name, 1, app.now(), app.activeRoomId).sessionToken);
}

type Json = { ok: boolean; code?: string; data?: any; detail?: Record<string, string> };
const json = async (r: Response): Promise<Json> => (await r.json()) as Json;
const list = (c: Jar, q = '') => listRoute(event(`/api/room/crates${q}`, 'GET', c));
const create = (c: Jar, b: unknown) => createRoute(event('/api/room/crates', 'POST', c, {}, b));
const get = (c: Jar, id: string, q = '') => getRoute(event(`/api/room/crates/${id}${q}`, 'GET', c, { id }));
const patch = (c: Jar, id: string, b: unknown) => patchRoute(event(`/api/room/crates/${id}`, 'PATCH', c, { id }, b));
const remove = (c: Jar, id: string) => deleteRoute(event(`/api/room/crates/${id}`, 'DELETE', c, { id }));
const items = (c: Jar, id: string, b: unknown) =>
	itemsRoute(event(`/api/room/crates/${id}/items`, 'PUT', c, { id }, b));
const restore = (c: Jar, id: string, b: unknown) =>
	restoreRoute(event(`/api/room/crates/${id}/restore`, 'POST', c, { id }, b));

async function crateWith(c: Jar, name: string, songIds: string[]): Promise<string> {
	const { id } = (await json(await create(c, { name }))).data as { id: string };
	for (const songId of songIds) expect((await items(c, id, { op: 'add', songId })).status).toBe(200);
	return id;
}

/** The host takes the room and locks crates, so everyone else is a guest who may not edit them. */
function lockCrates(app: App, host: Jar) {
	const hostId = app.singers.bySessionToken(host.get(SESSION_COOKIE))!.id;
	app.rooms.takeHost(app.activeRoomId, hostId, app.now());
	app.rooms.setHostLocks(app.activeRoomId, ['crates']);
}

test('D-09: a guest list omits hidden crates and crates with fewer than 3 ready songs', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	const full = await crateWith(host, 'Belters', ['m1', 'm2', 'm3']);
	const short = await crateWith(host, 'Duets', ['m1', 'm2']);
	const hidden = await crateWith(host, 'Late', ['m1', 'm2', 'm3', 'm4']);
	expect((await patch(host, hidden, { hidden: true })).status).toBe(200);
	lockCrates(app, host);
	const names = async (c: Jar, q = '') => ((await json(await list(c, q))).data as { id: string }[]).map((x) => x.id);
	expect(await names(guest)).toEqual([full]);
	// A guest asking for H-10's sheet still gets Discover's list.
	expect(await names(guest, '?for=feature')).toEqual([full]);
	// Someone who may edit crates sees every non-hidden one on the sheet, under-3-ready included.
	expect(await names(host, '?for=feature')).toEqual([full, short]);
	expect(await names(host)).toEqual([full]);
	expect((await list(host, '?for=everything')).status).toBe(400);
});

test('D-09: with crates locked, a guest create returns locked; the host still creates', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	lockCrates(app, host);
	const refused = await create(guest, { name: 'Mine' });
	expect(refused.status).toBe(403);
	expect(await json(refused)).toMatchObject({ ok: false, code: 'locked' });
	expect((await patch(guest, 'x', { name: 'y' })).status).toBe(403);
	expect((await create(host, { name: 'Belters' })).status).toBe(200);
	expect((await create(jar(), { name: 'Nobody' })).status).toBe(401);
});

test('D-11: a song whose making failed reads cant in a crate and does not count as ready', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	for (const id of ['m5', 'm6']) {
		const { instrumentalRef: _, ...rest } = song(id);
		app.mediaById.set(id, { ...rest, stemStatus: 'queued' });
	}
	app.failed.add('m5');
	const id = await crateWith(host, 'Belters', ['m1', 'm2', 'm5', 'm6']);
	const crate = (await json(await get(host, id))).data as {
		songs: { id: string; state: string }[];
		readyCount: number;
		readyNow: number;
	};
	expect(crate.songs.map((s) => [s.id, s.state])).toEqual([
		['m1', 'ready'],
		['m2', 'ready'],
		['m5', 'cant'],
		['m6', 'prep']
	]);
	expect(crate.readyCount).toBe(3);
	// A guest tile's "N ready" counts the made ones only, as the crate page's Ready now chip (#3926).
	expect(crate.readyNow).toBe(2);
	// Guests see a crate with 3 songs it can play; the failed one is not one of them.
	expect(((await json(await list(guest))).data as { id: string }[]).map((x) => x.id)).toEqual([id]);
	app.failed.add('m6');
	expect((await json(await list(guest))).data).toEqual([]);
});

test('D-12 (#3933): with nothing that can make songs, an unmade song reads held in a crate, and still counts', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	const { instrumentalRef: _, ...rest } = song('m6');
	app.mediaById.set('m6', { ...rest, stemStatus: 'queued' });
	const id = await crateWith(host, 'Belters', ['m1', 'm2', 'm6']);
	app.maker = false;
	const crate = (await json(await get(guest, id))).data as {
		songs: { id: string; state: string }[];
		readyCount: number;
	};
	expect(crate.songs.map((s) => [s.id, s.state])).toEqual([
		['m1', 'ready'],
		['m2', 'ready'],
		['m6', 'held']
	]);
	// D-09's gate is unchanged: a held song is one a maker will make, so the crate still lists for guests.
	expect(crate.readyCount).toBe(3);
	expect(((await json(await list(guest))).data as { id: string }[]).map((x) => x.id)).toEqual([id]);
	app.maker = true;
	const back = (await json(await get(guest, id))).data as { songs: { state: string }[] };
	expect(back.songs.map((s) => s.state)).toEqual(['ready', 'ready', 'prep']);
});

test("G-08: a crate's songs carry `sung` as Search's do, for C2's \"Sung 3× here\"", async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	for (let i = 0; i < 3; i++) app.playLog.record('m1', `t${i}`, app.now());
	const id = await crateWith(host, 'Belters', ['m1', 'm2', 'm3']);
	const crate = (await json(await get(host, id))).data as { songs: { id: string; sung?: number }[] };
	expect(crate.songs.map((s) => [s.id, s.sung])).toEqual([
		['m1', 3],
		['m2', undefined],
		['m3', undefined]
	]);
});

test('D-09: create, get and patch answer the crate as the wire sees it', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const meId = app.singers.bySessionToken(me.get(SESSION_COOKIE))!.id;
	const made = await json(await create(me, { name: '  Belters ', phase: 'peak' }));
	expect(made.data).toEqual({
		id: made.data.id,
		name: 'Belters',
		phase: 'peak',
		hidden: false,
		order: 0,
		count: 0,
		readyCount: 0,
		readyNow: 0,
		featured: false,
		by: { singerId: meId }
	});
	expect((await create(me, { name: '' })).status).toBe(400);
	expect((await create(me, { name: 'x'.repeat(25) })).status).toBe(400);
	expect((await create(me, { name: 'Ok', phase: 'dawn' })).status).toBe(400);
	const second = (await json(await create(me, { name: 'Duets' }))).data.id as string;
	// Moving the second crate first reorders the room's crates.
	const moved = await json(await patch(me, second, { order: 0, name: 'Duets!', phase: null }));
	expect(moved.data).toMatchObject({ id: second, order: 0, name: 'Duets!', phase: null });
	expect((await json(await get(me, made.data.id))).data).toMatchObject({ order: 1, items: [], songs: [] });
	expect((await patch(me, second, { hidden: 'yes' })).status).toBe(400);
	expect((await patch(me, 'nope', { name: 'x' })).status).toBe(404);
});

test('#3821: a patch whose body is not JSON, or not an object, is 400 and changes nothing', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = (await json(await create(me, { name: 'Belters' }))).data.id as string;
	const rev = (app as { cratesRev?: number }).cratesRev;
	for (const raw of ['{"name": "Car"', '["Car"]', 'null']) {
		const e = event(`/api/room/crates/${id}`, 'PATCH', me, { id }) as unknown as { request: Request };
		const headers = { host: '192.168.1.20:3000', 'content-type': 'application/json' };
		e.request = new Request(e.request.url, { method: 'PATCH', headers, body: raw });
		expect([raw, (await patchRoute(e as never)).status]).toEqual([raw, 400]);
	}
	expect((await json(await get(me, id))).data.name).toBe('Belters');
	expect((app as { cratesRev?: number }).cratesRev).toBe(rev);
});

test('D-09: a guest opening a hidden or under-3 crate gets 404 (S-03); an editor opens it', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	const short = await crateWith(host, 'Duets', ['m1']);
	const full = await crateWith(host, 'Belters', ['m1', 'm2', 'm3']);
	lockCrates(app, host);
	expect((await get(guest, short)).status).toBe(404);
	expect((await json(await get(guest, full))).data).toMatchObject({ count: 3, readyCount: 3 });
	expect((await get(host, short)).status).toBe(200);
	// #4939: C-13 opens any crate C-12 lists (`?all=1`), read-only while `crates` is locked; an unknown one is still 404.
	expect((await json(await get(guest, short, '?all=1'))).data).toMatchObject({ count: 1 });
	expect((await get(guest, 'nope', '?all=1')).status).toBe(404);
	expect((await get(jar(), short, '?all=1')).status).toBe(401);
});

test('D-09: items are added, moved and removed one at a time, each with an undo token', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2']);
	const added = await json(await items(me, id, { op: 'add', songId: 'm3' }));
	expect(added.data.items.map((i: { songId: string }) => i.songId)).toEqual(['m1', 'm2', 'm3']);
	expect(typeof added.data.undo).toBe('string');
	expect(await json(await items(me, id, { op: 'add', songId: 'm1' }))).toMatchObject({ code: 'duplicate' });
	expect((await items(me, id, { op: 'add', songId: 'ghost' })).status).toBe(404);
	const third = added.data.items[2].id as string;
	const moved = await json(await items(me, id, { op: 'move', itemId: third, toIndex: 0 }));
	expect(moved.data.items.map((i: { songId: string; position: number }) => [i.songId, i.position])).toEqual([
		['m3', 0],
		['m1', 1],
		['m2', 2]
	]);
	expect((await items(me, id, { op: 'move', itemId: third, toIndex: 3 })).status).toBe(400);
	const gone = await json(await items(me, id, { op: 'remove', itemId: third }));
	expect(gone.data.items.map((i: { songId: string }) => i.songId)).toEqual(['m1', 'm2']);
	expect((await items(me, id, { op: 'remove', itemId: third })).status).toBe(404);
	expect((await items(me, id, { op: 'shuffle' })).status).toBe(400);
	expect((await items(me, 'nope', { op: 'add', songId: 'm1' })).status).toBe(404);
	// A song that left the library drops out of the crate's reads.
	app.mediaById.delete('m2');
	expect((await json(await get(me, id))).data).toMatchObject({ count: 1, readyCount: 1 });
});

test('D-09: delete tells the room, and Undo within 10 s brings the crate back with its items, once', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	const { undo } = (await json(await remove(me, id))).data as { undo: string };
	expect(app.notices).toMatchObject([{ key: 'notice.crate', what: 'delete', name: 'Belters' }]);
	expect((await get(me, id)).status).toBe(404);
	expect((await json(await list(me))).data).toEqual([]);
	expect((await remove(me, id)).status).toBe(404);
	expect((await restore(me, id, { undo: 'forged' })).status).toBe(410);
	const back = await json(await restore(me, id, { undo }));
	expect(back.data).toMatchObject({ id, name: 'Belters', count: 3, order: 0 });
	expect((await restore(me, id, { undo })).status).toBe(410);
	// After the window the token is spent for good, and the daily sweep removes long-deleted crates.
	const again = (await json(await remove(me, id))).data.undo as string;
	app.clock += 10_000;
	expect((await restore(me, id, again)).status).toBe(400);
	expect((await restore(me, id, { undo: again })).status).toBe(410);
	expect(app.crates.purgeDeleted(app.clock)).toBe(1);
	expect(app.crates.itemsOf([id])).toEqual([]);
});

test('D-09: one phone makes at most 60 crates a minute; edits and reorders are not capped', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const other = person(app, 'Gus');
	let id = '';
	for (let i = 0; i < 60; i++) {
		const r = await create(me, { name: `C${i}` });
		expect(r.status, `create ${i}`).toBe(200);
		id = (await json(r)).data.id;
	}
	const refused = await create(me, { name: 'One more' });
	expect(refused.status).toBe(429);
	expect(refused.headers.get('retry-after')).toBe('60');
	expect((await create(other, { name: 'Mine' })).status).toBe(200);
	for (let i = 0; i < 30; i++) expect((await patch(me, id, { order: i % 2 })).status).toBe(200);
	app.clock += 60_000;
	expect((await create(me, { name: 'Next minute' })).status).toBe(200);
});

test('D-09: a room holds at most 200 crates, deleted ones counted until the sweep', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	seedRows(app.db, { participants: ['seed'], room: app.activeRoomId });
	for (let i = 0; i < 199; i++) app.crates.create(app.activeRoomId, `C${i}`, null, 'seed', T0);
	const last = (await json(await create(me, { name: 'Last' }))).data.id as string;
	expect((await remove(me, last)).status).toBe(200);
	const full = await create(me, { name: 'Over' });
	expect(full.status).toBe(403);
	expect(await json(full)).toMatchObject({ code: 'forbidden', detail: { limit: '200' } });
	app.crates.purgeDeleted(app.clock);
	expect((await create(me, { name: 'Room again' })).status).toBe(200);
});

// ENC-API-046 (D-09, DL-BLD-56): the featured crate.
const feature = (c: Jar, crateId: string | null) =>
	featureRoute(event('/api/room/featured-crate', 'PUT', c, {}, { crateId }));
const featuredId = (app: App) => app.rooms.featured(app.activeRoomId).crateId;

/** The room as a phone sees it, with the featured crate the server holds. */
function roomView(app: App) {
	const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: [], media: [], online: [], away: [] };
	const idle: PlaybackState = {
		currentEntryId: null,
		positionSec: 0,
		isPlaying: false,
		keyShift: 0,
		background: null,
		guideLevel: null
	};
	return buildRoomSnapshot(
		sync,
		idle,
		factsFor({
			roomId: app.activeRoomId,
			code: 'ABC123',
			viewer: undefined,
			tvStatus: 'none',
			now: app.now(),
			cheers: EMPTY_CHEERS,
			featuredCrateId: featuredId(app),
			featuredShelf: app.rooms.featuredShelf(app.activeRoomId),
			cratesRev: cratesRevOf(),
			started: true,
			canKey: true,
			cap: 20,
			phase: WARMUP,
			recap: nothingSung(0)
		})
	);
}
/** The installed app's `cratesRev`: routes write it on the app `getApp()` returns, the global copy. */
const cratesRevOf = () =>
	((globalThis as Record<PropertyKey, unknown>)[APP_KEY] as { cratesRev?: number }).cratesRev ?? 0;

test('D-09: featuring a crate emits room.patch {featuredCrateId} to phones and the TV, with a notice', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	const other = await crateWith(me, 'Duets', ['m1', 'm2', 'm3']);
	const before = roomView(app);
	app.notices.length = 0;
	expect(await json(await feature(me, id))).toEqual({ ok: true, data: {} });
	// roomChanged sends every socket its deltas, the TV's included; this is the delta it carries.
	// D-42: a crate change, so the same patch also carries the room's new `cratesRev`.
	expect(diffSnapshots(before, roomView(app))).toContainEqual({
		type: 'room.patch',
		patch: { featuredCrateId: id, cratesRev: cratesRevOf() }
	});
	expect(app.notices).toMatchObject([{ key: 'notice.crate', what: 'feature', name: 'Belters' }]);
	const listed = (await json(await list(me))).data as { id: string; featured: boolean }[];
	expect(listed.map((c) => [c.id, c.featured])).toEqual([
		[id, true],
		[other, false]
	]);
	expect(await json(await feature(me, null))).toEqual({ ok: true, data: {} });
	expect(featuredId(app)).toBeNull();
	expect(app.notices.at(-1)).toMatchObject({ what: 'unfeature', name: 'Belters' });
	expect((await feature(me, 'nope')).status).toBe(404);
	expect((await feature(me, 7 as never)).status).toBe(400);
});

test('D-09: with crates locked, a guest cannot feature; hiding or deleting the featured crate stops featuring it', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	const id = await crateWith(host, 'Belters', ['m1', 'm2', 'm3']);
	const second = await crateWith(host, 'Duets', ['m1', 'm2', 'm3']);
	lockCrates(app, host);
	expect((await feature(guest, id)).status).toBe(403);
	await feature(host, id);
	expect((await patch(host, id, { hidden: true })).status).toBe(200);
	expect(featuredId(app)).toBeNull();
	await feature(host, second);
	await remove(host, second);
	expect(featuredId(app)).toBeNull();
});

// #6231: a built-in shelf featured by hand.
const featureShelf = (c: Jar, shelf: unknown) => shelfRoute(event('/api/room/featured-shelf', 'PUT', c, {}, { shelf }));
const featuredShelfOf = (app: App) => app.rooms.featuredShelf(app.activeRoomId);

test('#6231: featuring a built-in shelf ends a crate featured by hand, and a crate ends the shelf', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	await feature(me, id);
	const before = roomView(app);
	expect(await json(await featureShelf(me, 'room-loves'))).toEqual({ ok: true, data: {} });
	expect(featuredShelfOf(app)).toBe('room-loves');
	expect(featuredId(app)).toBeNull();
	expect(diffSnapshots(before, roomView(app))).toContainEqual({
		type: 'room.patch',
		patch: { featuredCrateId: null, featuredShelf: 'room-loves', cratesRev: cratesRevOf() }
	});
	await feature(me, id);
	expect(featuredShelfOf(app)).toBeNull();
	expect(featuredId(app)).toBe(id);
	await featureShelf(me, 'ready-tonight');
	expect(await json(await featureShelf(me, null))).toEqual({ ok: true, data: {} });
	expect(featuredShelfOf(app)).toBeNull();
	for (const bad of ['featured-crate', 'crates', 'nope', 7]) expect((await featureShelf(me, bad)).status).toBe(400);
});

test('#6231: with crates locked, a guest cannot feature a shelf', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	lockCrates(app, host);
	expect((await featureShelf(guest, 'room-loves')).status).toBe(403);
	expect(featuredShelfOf(app)).toBeNull();
	expect((await featureShelf(host, 'room-loves')).status).toBe(200);
});

test('D-09: a hidden crate cannot be featured, since guests would never see it', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	await patch(me, id, { hidden: true });
	app.notices.length = 0;
	const refused = await feature(me, id);
	expect(refused.status).toBe(400);
	expect(await json(refused)).toMatchObject({ code: 'bad_request', detail: { reason: 'hidden' } });
	expect(featuredId(app)).toBeNull();
	expect(app.notices).toEqual([]);
	await patch(me, id, { hidden: false });
	expect((await feature(me, id)).status).toBe(200);
});

test('#4931: a crate under 3 ready songs cannot be featured; at 3 it can', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2']);
	app.notices.length = 0;
	const refused = await feature(me, id);
	expect(refused.status).toBe(400);
	expect(await json(refused)).toMatchObject({ code: 'bad_request', detail: { reason: 'needs3' } });
	expect(featuredId(app)).toBeNull();
	expect(app.notices).toEqual([]);
	const full = await crateWith(me, 'Duets', ['m1', 'm2', 'm3']);
	expect((await feature(me, full)).status).toBe(200);
});

test('#5020: an Undo of Stop featuring puts back the crate just taken off, under 3 ready songs, once', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2']);
	const put = (body: object) => featureRoute(event('/api/room/featured-crate', 'PUT', me, {}, body));
	// Featured while it had 3 ready (the store's own write here), then stopped by hand.
	app.rooms.setFeatured(app.activeRoomId, id, null, app.now());
	expect((await feature(me, null)).status).toBe(200);
	expect((await put({ crateId: id, restore: 'yes' })).status).toBe(400);
	app.clock += 9_000;
	expect((await put({ crateId: id, restore: true })).status).toBe(200);
	expect(featuredId(app)).toBe(id);
	// Used up: off again by a bare store write (no take-off noted), the same restore is counted.
	app.rooms.setFeatured(app.activeRoomId, null, null, app.now());
	expect((await put({ crateId: id, restore: true })).status).toBe(400);
});

test('#5020: a hide, delete or phase swap after a hand take-off is the last one off, so the earlier crate is counted', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const put = (body: object) => featureRoute(event('/api/room/featured-crate', 'PUT', me, {}, body));
	const a = await crateWith(me, 'Belters', ['m1', 'm2']);
	const b = await crateWith(me, 'Duets', ['m1', 'm2', 'm3']);
	app.rooms.setFeatured(app.activeRoomId, a, null, app.now());
	expect((await feature(me, b)).status).toBe(200);
	expect(unfeatureIf(app as never, b)).toBe(true);
	app.clock += 1_000;
	expect((await put({ crateId: a, restore: true })).status).toBe(400);
	// A phase swap takes a crate off too: the hand pick before it is no longer the last one off.
	const late = await crateWith(me, 'Last call', ['m1', 'm2', 'm3']);
	await patch(me, late, { phase: 'late' });
	app.rooms.setFeatured(app.activeRoomId, a, null, app.now());
	expect((await feature(me, null)).status).toBe(200);
	expect(featureForPhase(app as never, 'late')).toBe(true);
	expect(featureForPhase(app as never, 'warmup')).toBe(true);
	expect((await put({ crateId: a, restore: true })).status).toBe(400);
});

test('#5020: any other restore is counted: a crate never taken off, or one past its Undo window', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2']);
	const other = await crateWith(me, 'Duets', ['m1']);
	const put = (body: object) => featureRoute(event('/api/room/featured-crate', 'PUT', me, {}, body));
	app.rooms.setFeatured(app.activeRoomId, id, null, app.now());
	await feature(me, null);
	const never = await put({ crateId: other, restore: true });
	expect(await json(never)).toMatchObject({ code: 'bad_request', detail: { reason: 'needs3' } });
	app.clock += 10_001;
	expect((await put({ crateId: id, restore: true })).status).toBe(400);
	expect(featuredId(app)).toBeNull();
});

test('D-09: a phase change features the linked crate unless a crate is featured by hand (DL-BLD-56)', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const late = await crateWith(me, 'Last call', ['m1', 'm2', 'm3']);
	await patch(me, late, { phase: 'late' });
	const mine = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	// The phase starts with no hand pick: its linked crate is featured, and a phase without one empties the slot.
	expect(featureForPhase(app as never, 'late')).toBe(true);
	expect(featuredId(app)).toBe(late);
	expect(featureForPhase(app as never, 'warmup')).toBe(true);
	expect(featuredId(app)).toBeNull();
	// A hand pick stays through every phase change.
	await feature(me, mine);
	expect(featureForPhase(app as never, 'late')).toBe(false);
	expect(featuredId(app)).toBe(mine);
	// Stopping a hand pick lets the current phase's linked crate take over at once.
	app.phase = 'late';
	await feature(me, null);
	expect(featuredId(app)).toBe(late);
	// Stopping the phase's own pick leaves the slot empty.
	await feature(me, null);
	expect(featuredId(app)).toBeNull();
});

test('D-09: starter suggestions are four names, none a crate the room already has', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const names = async () =>
		(
			(await json(await suggestionsRoute(event('/api/room/crates/suggestions', 'GET', me)))).data as {
				name: string;
			}[]
		).map((s) => s.name);
	expect(await names()).toEqual(['Belters', 'Duets', 'Warm-up', 'Last call']);
	await create(me, { name: 'duets' });
	expect(await names()).toEqual(['Belters', 'Warm-up', 'Last call']);
	expect((await suggestionsRoute(event('/api/room/crates/suggestions', 'GET', jar()))).status).toBe(401);
});

// ENC-API-142 (D-42): the crate editor.
const songIds = (j: Json) => (j.data.items as { songId: string }[]).map((i) => i.songId);

test('D-42: ?all=1 lists every crate to any joined person, hidden and under 3 ready too, featured first', async () => {
	const app = installApp();
	const host = person(app, 'Hana');
	const guest = person(app, 'Gus');
	const short = await crateWith(host, 'Duets', ['m1']);
	const full = await crateWith(host, 'Belters', ['m1', 'm2', 'm3']);
	const hidden = await crateWith(host, 'Late', ['m1', 'm2', 'm3']);
	await patch(host, hidden, { hidden: true });
	await feature(host, full);
	lockCrates(app, host);
	const all = (await json(await list(guest, '?all=1'))).data as { id: string }[];
	expect(all.map((c) => c.id)).toEqual([full, short, hidden]);
	// Read-only for the guest: locked, so a write is still refused.
	expect((await items(guest, full, { op: 'add', songId: 'm4' })).status).toBe(403);
	expect((await list(jar(), '?all=1')).status).toBe(401);
});

test('D-42: add-many adds in order at the end, skips songs already in or not in the library, and one Undo takes them all out', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1']);
	const added = await json(await items(me, id, { op: 'add-many', songIds: ['m3', 'm1', 'ghost', 'm2'] }));
	expect(songIds(added)).toEqual(['m1', 'm3', 'm2']);
	const undone = await json(await items(me, id, { op: 'undo', undo: added.data.undo }));
	expect(songIds(undone)).toEqual(['m1']);
	// More than 50 at once, or an empty list, is refused.
	const many = Array.from({ length: 51 }, (_, i) => `s${i}`);
	expect((await items(me, id, { op: 'add-many', songIds: many })).status).toBe(400);
	expect((await items(me, id, { op: 'add-many', songIds: [] })).status).toBe(400);
});

test('D-42: undo applies the inverse against the crate as it is now, once, and only for its own crate', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	const other = await crateWith(me, 'Duets', ['m1']);
	const start = await json(await get(me, id));
	const [i1, i2] = start.data.items as { id: string }[];
	// remove → the song comes back where it was.
	const removed = await json(await items(me, id, { op: 'remove', itemId: i2!.id }));
	expect(songIds(await json(await items(me, id, { op: 'undo', undo: removed.data.undo })))).toEqual(['m1', 'm2', 'm3']);
	// Spent: the same token again is 410, and so is it on another crate.
	expect((await items(me, id, { op: 'undo', undo: removed.data.undo })).status).toBe(410);
	const moved = await json(await items(me, id, { op: 'move', itemId: i1!.id, toIndex: 2 }));
	expect(songIds(moved)).toEqual(['m2', 'm3', 'm1']);
	expect((await items(me, other, { op: 'undo', undo: moved.data.undo })).status).toBe(410);
	// move → back to its index, even though the list moved on in between.
	await items(me, id, { op: 'add', songId: 'm4' });
	expect(songIds(await json(await items(me, id, { op: 'undo', undo: moved.data.undo })))).toEqual([
		'm1',
		'm2',
		'm3',
		'm4'
	]);
	// add → that item comes out; an undo of an item already gone takes nothing else.
	const added = await json(await items(me, other, { op: 'add', songId: 'm2' }));
	const m2 = (added.data.items as { id: string; songId: string }[]).find((x) => x.songId === 'm2')!;
	await items(me, other, { op: 'remove', itemId: m2.id });
	expect(songIds(await json(await items(me, other, { op: 'undo', undo: added.data.undo })))).toEqual(['m1']);
	expect((await items(me, id, { op: 'undo', undo: 'forged' })).status).toBe(410);
});

test('D-42: restore within 10 s brings back the crate featured, unless something else was featured since', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	const other = await crateWith(me, 'Duets', ['m1', 'm2', 'm3']);
	await feature(me, id);
	const first = (await json(await remove(me, id))).data as { undo: string };
	expect(featuredId(app)).toBeNull();
	expect((await restore(me, id, { undo: first.undo })).status).toBe(200);
	expect(featuredId(app)).toBe(id);
	// Deleted again, and Duets featured meanwhile: the crate comes back, Duets stays featured.
	const second = (await json(await remove(me, id))).data as { undo: string };
	await feature(me, other);
	await restore(me, id, { undo: second.undo });
	expect(featuredId(app)).toBe(other);
});

test('D-42: every crate change bumps cratesRev, sent as room.patch; a read does not', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const before = roomView(app);
	const id = await crateWith(me, 'Belters', ['m1', 'm2']);
	expect(cratesRevOf()).toBe(3);
	expect(diffSnapshots(before, roomView(app))).toContainEqual({ type: 'room.patch', patch: { cratesRev: 3 } });
	await list(me, '?all=1');
	await get(me, id);
	expect(cratesRevOf()).toBe(3);
	// A refused write moves nothing.
	await items(me, id, { op: 'add', songId: 'm1' });
	expect(cratesRevOf()).toBe(3);
	await patch(me, id, { name: 'Bangers' });
	expect(cratesRevOf()).toBe(4);
});

test("#4544: another singer's waiting Surprise is out of a crate for every other phone; its singer still sees it", async () => {
	const app = installApp();
	const ana = person(app, 'Ana');
	const theo = person(app, 'Theo');
	const id = await crateWith(ana, 'Classics', ['m1', 'm2', 'm3']);
	const theoId = app.singers.bySessionToken(theo.get(SESSION_COOKIE))!.id;
	app.state.entries.push({ id: 'e-1', singerId: theoId, mediaId: 'm1', status: 'queued', surprise: true, addedAt: T0 });

	const hers = (await json(await get(ana, id))).data as { readyCount: number; songs: { id: string }[] };
	expect(hers.songs.map((s) => s.id)).toEqual(['m2', 'm3']);
	expect(hers.readyCount).toBe(2);
	// Two songs she may see: under Discover's 3, so her browse list has no Classics.
	expect(((await json(await list(ana))).data as { id: string }[]).map((c) => c.id)).toEqual([]);
	// Her own edit answers the crate as she sees it too.
	const added = (await json(await items(ana, id, { op: 'add', songId: 'm4' }))).data as { items: { songId: string }[] };
	expect(added.items.map((i) => i.songId)).toEqual(['m2', 'm3', 'm4']);

	const his = (await json(await get(theo, id))).data as { readyCount: number; songs: { id: string }[] };
	expect(his.songs.map((s) => s.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
	expect(his.readyCount).toBe(4);
});

test("#4569: adding another singer's waiting Surprise answers as a missing song, never 409 duplicate", async () => {
	const app = installApp();
	const ana = person(app, 'Ana');
	const theo = person(app, 'Theo');
	const id = await crateWith(ana, 'Classics', ['m1']);
	const theoId = app.singers.bySessionToken(theo.get(SESSION_COOKIE))!.id;
	for (const mediaId of ['m1', 'm2'])
		app.state.entries.push({ id: `e-${mediaId}`, singerId: theoId, mediaId, status: 'queued', surprise: true });
	// m1 is in the crate, m2 is not: both read as a song she has not got.
	for (const songId of ['m1', 'm2'])
		expect(await json(await items(ana, id, { op: 'add', songId }))).toMatchObject({ ok: false, code: 'not_found' });
	const many = await json(await items(ana, id, { op: 'add-many', songIds: ['m2', 'm3'] }));
	expect((many.data as { items: { songId: string }[] }).items.map((i) => i.songId)).toEqual(['m3']);
	// Its singer adds it like any song: m2 was left out above, and m1 is already there.
	expect((await items(theo, id, { op: 'add', songId: 'm2' })).status).toBe(200);
	expect((await items(theo, id, { op: 'add', songId: 'm1' })).status).toBe(409);
});
