// ENC-API-045 (03 D-09): crates belong to the box, per room. Discover lists only visible crates with 3+ ready songs;
// every write is canRoom('crates'); delete has a 10 s Undo; items are added, moved and removed one at a time.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { Crates } from '$lib/server/crates/repository';
import { createSigner } from '$lib/server/signed-token';
import { GET as listRoute, POST as createRoute } from '$routes/api/room/crates/+server';
import { GET as getRoute, PATCH as patchRoute, DELETE as deleteRoute } from '$routes/api/room/crates/[id]/+server';
import { PUT as itemsRoute } from '$routes/api/room/crates/[id]/items/+server';
import { POST as restoreRoute } from '$routes/api/room/crates/[id]/restore/+server';
import { GET as suggestionsRoute } from '$routes/api/room/crates/suggestions/+server';
import { PUT as featureRoute } from '$routes/api/room/featured-crate/+server';
import { featureForPhase } from '$lib/server/crates/featured';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { EMPTY_SONG_PROFILE, type Media, type Phase, type PlaybackState, type RoomNotice } from '$lib/contract';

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
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const notices: RoomNotice[] = [];
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		crates: new Crates(db),
		mediaById: new Map<string, Media>(['m1', 'm2', 'm3', 'm4'].map((id) => [id, song(id)])),
		pendingDeletes: new PendingDeletes(() => {}),
		roomChanged: (...n: RoomNotice[]) => void notices.push(...n),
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
	return { request, url, cookies, route: { id: path }, params } as never;
}

function person(app: App, name: string): Jar {
	return jar(app.singers.create(name, 1, app.now(), app.activeRoomId).sessionToken);
}

type Json = { ok: boolean; code?: string; data?: any; detail?: Record<string, string> };
const json = async (r: Response): Promise<Json> => (await r.json()) as Json;
const list = (c: Jar, q = '') => listRoute(event(`/api/room/crates${q}`, 'GET', c));
const create = (c: Jar, b: unknown) => createRoute(event('/api/room/crates', 'POST', c, {}, b));
const get = (c: Jar, id: string) => getRoute(event(`/api/room/crates/${id}`, 'GET', c, { id }));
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
	expect((await items(me, id, { op: 'add-many', songIds: ['m3'] })).status).toBe(400);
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
	return buildRoomSnapshot(sync, idle, {
		roomId: app.activeRoomId,
		code: 'ABC123',
		viewer: undefined,
		tvStatus: 'none',
		now: app.now(),
		cheers: EMPTY_CHEERS,
		featuredCrateId: featuredId(app)
	});
}

test('D-09: featuring a crate emits room.patch {featuredCrateId} to phones and the TV, with a notice', async () => {
	const app = installApp();
	const me = person(app, 'Hana');
	const id = await crateWith(me, 'Belters', ['m1', 'm2', 'm3']);
	const other = await crateWith(me, 'Duets', ['m1', 'm2', 'm3']);
	const before = roomView(app);
	app.notices.length = 0;
	expect(await json(await feature(me, id))).toEqual({ ok: true, data: {} });
	// roomChanged sends every socket its deltas, the TV's included; this is the delta it carries.
	expect(diffSnapshots(before, roomView(app))).toContainEqual({ type: 'room.patch', patch: { featuredCrateId: id } });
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
