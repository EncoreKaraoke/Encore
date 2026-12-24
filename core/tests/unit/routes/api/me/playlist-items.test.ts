// ENC-API-041 (03 D-08): a playlist's items (add, remove, move, Undo, replayed per Idempotency-Key) and Add all
// (preview + add) into the caller's picks, the owner's only (DL-OWN-07).
import { test, expect, afterEach, spyOn } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { NightLog } from '$lib/server/nights/repository';
import { PendingDeletes } from '$lib/server/media/library-manage';
import { Playlists } from '$lib/server/playlists/repository';
import { JobRepository } from '$lib/server/jobs/repository';
import { AttemptLedger } from '$lib/server/jobs/attempts-repository';
import { createSigner } from '$lib/server/signed-token';
import { playlistItems } from '$lib/server/db/schema';
import { addAll } from '$lib/server/playlists/add-all';
import { bansOf } from '$lib/server/banned';
import { serverHub } from '$lib/server/app';
import { handleQueueCommand } from '$lib/server/realtime/hub';
import { PICK_LIMIT_REFUSAL } from '$lib/server/realtime/queue-refusals';
import { runLineCmd, type LineOp } from '$lib/server/realtime/line-cmd';
import { POST as createRoute } from '$routes/api/me/playlists/+server';
import { PUT as itemsRoute } from '$routes/api/me/playlists/[id]/items/+server';
import { POST as previewRoute } from '$routes/api/me/playlists/[id]/add-all/preview/+server';
import { POST as addAllRoute } from '$routes/api/me/playlists/[id]/add-all/+server';
import { POST as undoRoute } from '$routes/api/me/playlists/[id]/add-all/undo/+server';
import { EMPTY_SONG_PROFILE, type Media, type MediaSource } from '$lib/contract';
import type { HubApp } from '$lib/server/app';

type AddAllApp = Parameters<typeof addAll>[0];
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

const song = (id: string, ready = true, source: MediaSource = 'youtube'): Media => ({
	id,
	source,
	sourceRef: `ref-${id}`,
	title: `Song ${id}`,
	artist: `Artist ${id}`,
	durationSec: 200,
	stemStatus: ready ? 'ready' : 'none',
	lyricsStatus: ready ? 'ready' : undefined,
	instrumentalRef: ready ? `derived/stems/${id}-instrumental.flac` : undefined,
	songProfile: EMPTY_SONG_PROFILE
});

function installApp() {
	const db = seedRows(migratedDb(), { media: ['ready1', 'ready2', 'ready3', 'unmade1', 'unmade2', 'meta', 'gone'] });
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		settings: new SettingsRepository(db),
		jobs: new JobRepository(db, new AttemptLedger(db)),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		mediaById: new Map<string, Media>([
			['ready1', song('ready1')],
			['ready2', song('ready2')],
			['unmade1', song('unmade1', false)],
			['unmade2', song('unmade2', false)],
			['meta', song('meta', false, 'spotify')]
		]),
		pendingDeletes: new PendingDeletes(() => {}),
		serverHub: (actor?: string) => serverHub(app as unknown as HubApp, actor),
		publish: () => {},
		now: (): number => clock.at,
		// What the real line add (serverHub → handleQueueCommand → prepareTurn) reads beyond the above.
		workerHub: {
			canMake: () => maker.on,
			canFetch: () => true,
			dispatch: () => {},
			isUnservable: () => false,
			makeSecPerAudioSec: () => maker.rate
		},
		media: { upsert: () => {} },
		mediaStore: { exists: async () => true },
		popularity: { recordAdd: () => {} }
	};
	const clock = { at: T0 };
	const maker = { on: true, rate: null as number | null };
	// No songs per guest (D-43) unless a test sets one, so the counts below are about the process cap alone.
	app.settings.setRoom({ songsPerGuest: null }, room.id);
	const full = { ...app, clock, maker, signer: createSigner(undefined, app.now) };
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = full;
	return full;
}
type App = ReturnType<typeof installApp>;
afterEach(() => void delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY]);

const jar = (token: string) => ({
	get: (n: string) => (n === SESSION_COOKIE ? token : undefined),
	set: () => {},
	delete: () => {}
});
function event(
	path: string,
	method: string,
	token: string,
	params: Record<string, string>,
	body?: unknown,
	opId?: string
) {
	const url = new URL(path, ORIGIN);
	const headers: Record<string, string> = { host: '192.168.1.20:3000' };
	if (body !== undefined) headers['content-type'] = 'application/json';
	if (opId) headers['idempotency-key'] = opId;
	const request = new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
	return routeEvent({ request, url, cookies: jar(token), route: { id: path }, params }) as never;
}
const guest = (app: App, name: string) => app.singers.create(name, 1, app.now(), app.activeRoomId);
type Json = { ok: boolean; code?: string; data?: any };
const json = async (r: Response): Promise<Json> => (await r.json()) as Json;

async function playlist(app: App, token: string): Promise<string> {
	return (await json(await createRoute(event('/api/me/playlists', 'POST', token, {}, { name: 'Belters' })))).data.id;
}
let n = 0;
const put = (token: string, id: string, op: unknown, opId = `op-${++n}`) =>
	itemsRoute(event(`/api/me/playlists/${id}/items`, 'PUT', token, { id }, op, opId));
const songIds = (r: Json) => (r.data.items as { songId: string }[]).map((i) => i.songId);

test('PUT items: add, move and remove, each with an undo; Undo puts it back and returns no new token', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const id = await playlist(app, theo.sessionToken);
	await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' });
	await put(theo.sessionToken, id, { op: 'add', songId: 'ready2' });
	const added = await json(await put(theo.sessionToken, id, { op: 'add', songId: 'unmade1' }));
	expect(added.ok).toBe(true);
	expect(songIds(added)).toEqual(['ready1', 'ready2', 'unmade1']);
	expect(typeof added.data.undo).toBe('string');

	const third = added.data.items[2].id as string;
	const moved = await json(await put(theo.sessionToken, id, { op: 'move', itemId: third, toIndex: 0 }));
	expect(songIds(moved)).toEqual(['unmade1', 'ready1', 'ready2']);
	const back = await json(await put(theo.sessionToken, id, { op: 'undo', undo: moved.data.undo }));
	expect(songIds(back)).toEqual(['ready1', 'ready2', 'unmade1']);
	expect(back.data.undo).toBeUndefined();

	const first = back.data.items[0].id as string;
	const removed = await json(await put(theo.sessionToken, id, { op: 'remove', itemId: first }));
	expect(songIds(removed)).toEqual(['ready2', 'unmade1']);
	const restored = await json(await put(theo.sessionToken, id, { op: 'undo', undo: removed.data.undo }));
	expect(songIds(restored)).toEqual(['ready1', 'ready2', 'unmade1']);
	// A token is used once.
	const again = await put(theo.sessionToken, id, { op: 'undo', undo: removed.data.undo });
	expect([again.status, (await json(again)).code]).toEqual([410, 'undo_expired']);
});

test('AC3: a duplicate add returns 409 duplicate', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const id = await playlist(app, theo.sessionToken);
	await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' });
	const dup = await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' });
	expect([dup.status, (await json(dup)).code]).toEqual([409, 'duplicate']);
});

test("#4569: adding another singer's waiting Surprise is 404 not_found, even when it is already in the list", async () => {
	const app = installApp();
	const ana = guest(app, 'Ana');
	const theo = guest(app, 'Theo');
	const id = await playlist(app, ana.sessionToken);
	await put(ana.sessionToken, id, { op: 'add', songId: 'ready1' });
	const turns = ['ready1', 'ready2'].map((mediaId) => ({
		id: `e-${mediaId}`,
		singerId: theo.id,
		mediaId,
		status: 'queued',
		surprise: true,
		addedAt: T0
	}));
	app.state.hydrate(turns as never, null);
	for (const songId of ['ready1', 'ready2']) {
		const r = await put(ana.sessionToken, id, { op: 'add', songId });
		expect([r.status, (await json(r)).code]).toEqual([404, 'not_found']);
	}
	const his = await playlist(app, theo.sessionToken);
	expect((await put(theo.sessionToken, his, { op: 'add', songId: 'ready2' })).status).toBe(200);
});

test('D-08: the same Idempotency-Key gets the first reply back and applies once; an Undo past 10 min is 410', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const id = await playlist(app, theo.sessionToken);
	const first = await json(await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' }, 'same'));
	const resent = await json(await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' }, 'same'));
	expect(resent).toEqual(first);
	expect(app.db.select().from(playlistItems).all()).toHaveLength(1);
	app.clock.at += 10 * 60_000 + 1;
	const late = await put(theo.sessionToken, id, { op: 'undo', undo: first.data.undo });
	expect([late.status, (await json(late)).code]).toEqual([410, 'undo_expired']);
});

test('PUT items refuses a bad op, a missing Idempotency-Key, an unknown song or item, and someone else’s list', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const maya = guest(app, 'Maya');
	const id = await playlist(app, theo.sessionToken);
	for (const bad of [{ op: 'drop' }, { op: 'add' }, { op: 'move', itemId: 'x', toIndex: -1 }, { op: 'undo' }])
		expect((await put(theo.sessionToken, id, bad)).status).toBe(400);
	const add = { op: 'add', songId: 'ready1' };
	const noKey = await itemsRoute(event(`/api/me/playlists/${id}/items`, 'PUT', theo.sessionToken, { id }, add));
	expect(noKey.status).toBe(400);
	expect((await put(theo.sessionToken, id, { op: 'add', songId: 'nope' })).status).toBe(404);
	expect((await put(theo.sessionToken, id, { op: 'move', itemId: 'nope', toIndex: 0 })).status).toBe(404);
	expect((await put(maya.sessionToken, id, { op: 'add', songId: 'ready1' })).status).toBe(404);
	expect((await put(maya.sessionToken, id, { op: 'remove', itemId: 'nope' })).status).toBe(404);
});

test('#5277: a remove of an item already gone leaves the list as asked: ok, the list, and no Undo', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const id = await playlist(app, theo.sessionToken);
	await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' });
	const r = await put(theo.sessionToken, id, { op: 'remove', itemId: 'nope' });
	const body = await json(r);
	expect(r.status).toBe(200);
	expect(songIds(body)).toEqual(['ready1']);
	expect(body.data.undo).toBeUndefined();
});

test('#5277: after a restart, a replayed remove whose first reply was lost is ok, and applies nothing twice', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const id = await playlist(app, theo.sessionToken);
	await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' });
	const kept = await json(await put(theo.sessionToken, id, { op: 'add', songId: 'ready2' }));
	const item = kept.data.items[0].id as string;
	const first = await json(await put(theo.sessionToken, id, { op: 'remove', itemId: item }, 'rm-1'));
	expect(songIds(first)).toEqual(['ready2']);
	// A restart: the same database, a new app object, so the reply memo is empty.
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = { ...app };
	const replay = await put(theo.sessionToken, id, { op: 'remove', itemId: item }, 'rm-1');
	const body = await json(replay);
	expect(replay.status).toBe(200);
	expect(songIds(body)).toEqual(['ready2']);
	expect(body.data.undo).toBeUndefined();
});

test('#5277: a replayed add after a restart is still 409 duplicate; the phone reads it as landed (ops.ts)', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	const id = await playlist(app, theo.sessionToken);
	expect((await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' }, 'add-1')).status).toBe(200);
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = { ...app };
	const replay = await put(theo.sessionToken, id, { op: 'add', songId: 'ready1' }, 'add-1');
	expect([replay.status, (await json(replay)).code]).toEqual([409, 'duplicate']);
	expect(app.db.select().from(playlistItems).all()).toHaveLength(1);
});

/** Theo's list: two ready, two unmade, one that can't be made (a metadata-only source), one gone from the library, and
 *  one already in his picks. */
async function fixture(app: App) {
	const theo = guest(app, 'Theo');
	const id = await playlist(app, theo.sessionToken);
	for (const songId of ['ready1', 'ready2', 'unmade1', 'unmade2', 'meta'])
		await put(theo.sessionToken, id, { op: 'add', songId });
	app.mediaById.set('gone', song('gone'));
	await put(theo.sessionToken, id, { op: 'add', songId: 'gone' });
	app.mediaById.delete('gone');
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 't-mine', mediaId: 'ready2', singerId: theo.id, status: 'queued', addedAt: T0, rotationSeq: 0 }
	});
	return { theo, id };
}
const preview = (token: string, id: string) =>
	previewRoute(event(`/api/me/playlists/${id}/add-all/preview`, 'POST', token, { id }));

test("#4569: Add all counts another singer's waiting Surprise as gone, and never adds it", async () => {
	const app = installApp();
	const ana = guest(app, 'Ana');
	const theo = guest(app, 'Theo');
	const id = await playlist(app, ana.sessionToken);
	for (const songId of ['ready1', 'ready2']) await put(ana.sessionToken, id, { op: 'add', songId });
	const turn = { id: 'e-t', singerId: theo.id, mediaId: 'ready1', status: 'queued', surprise: true, addedAt: T0 };
	app.state.hydrate([turn] as never, null);
	const r = await json(await preview(ana.sessionToken, id));
	expect(r.data).toMatchObject({ ready: 1, cantMake: 1 });
	const row = app.playlists.get({ singerId: ana.id, personId: null }, id)!;
	const asked: string[] = [];
	addAll(app as unknown as AddAllApp, row, ana.id, (m) => (asked.push(m), `turn-${m}`));
	expect(asked).toEqual(['ready2']);
});

test('AC1: the preview counts match the fixture: ready, unmade, cant (and gone), already', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	const r = await json(await preview(theo.sessionToken, id));
	expect(r).toEqual({ ok: true, data: { ready: 1, needPrep: 2, cantMake: 2, already: 1, dontFit: 0 } });
});

test('#5160: the preview says how long the songs to be made take, from the box’s own rate', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	// 1.5 s of making per second of a 200 s song: 300 s, 5 min.
	app.maker.rate = 1.5;
	expect((await json(await preview(theo.sessionToken, id))).data).toMatchObject({ needPrep: 2, prepMin: 5 });
});

test('D-49: Add all skips a banned song and counts it in cantMake; every other song is added', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	expect(bansOf(app as unknown as Parameters<typeof bansOf>[0]).add('Song ready1', 'Artist ready1', T0).ok).toBe(true);
	expect((await json(await preview(theo.sessionToken, id))).data).toEqual({
		ready: 0,
		needPrep: 2,
		cantMake: 3,
		already: 1,
		dontFit: 0
	});
	const row = app.playlists.get({ singerId: theo.id, personId: null }, id)!;
	const asked: string[] = [];
	const report = addAll(app as unknown as AddAllApp, row, theo.id, (m) => (asked.push(m), `turn-${m}`));
	expect(asked).toEqual(['unmade1', 'unmade2']);
	expect(report).toMatchObject({ cantMake: 3, added: ['turn-unmade1', 'turn-unmade2'] });
});

test('#5296: a song whose making failed tonight counts in cantMake and is never added; a ready one still is', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	// unmade1 failed tonight; ready1 is ready, so a failure on record does not take it.
	app.jobs.songFailed = (m: string) => m === 'unmade1' || m === 'ready1';
	expect((await json(await preview(theo.sessionToken, id))).data).toEqual({
		ready: 1,
		needPrep: 1,
		cantMake: 3,
		already: 1,
		dontFit: 0
	});
	const row = app.playlists.get({ singerId: theo.id, personId: null }, id)!;
	const asked: string[] = [];
	addAll(app as unknown as AddAllApp, row, theo.id, (m) => (asked.push(m), `turn-${m}`));
	expect(asked).toEqual(['ready1', 'unmade2']);
});

test('AC2: Add all never exceeds the pick limit and reports dontFit; it adds only what fits, in list order', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	app.settings.setGlobal({ maxProcessesPerSinger: 1 });
	expect((await json(await preview(theo.sessionToken, id))).data).toEqual({
		ready: 1,
		needPrep: 2,
		cantMake: 2,
		already: 1,
		dontFit: 1
	});
	const row = app.playlists.get({ singerId: theo.id, personId: null }, id)!;
	const asked: string[] = [];
	const report = addAll(app as unknown as AddAllApp, row, theo.id, (m) => {
		asked.push(m);
		return `turn-${m}`;
	});
	expect(asked).toEqual(['ready1', 'unmade1']);
	expect(report).toMatchObject({ dontFit: 1, added: ['turn-ready1', 'turn-unmade1'] });
	// A song the line refuses when it runs counts as not fitting.
	const refused = addAll(app as unknown as AddAllApp, row, theo.id, () => null);
	expect(refused).toMatchObject({ dontFit: 3, added: [] });
});

/** The preview, then the add through the route and the real line add (serverHub → handleQueueCommand → prepareTurn). */
async function previewThenAdd(app: App, token: string, id: string) {
	const counts = (await json(await preview(token, id))).data;
	const route = addAllRoute(event(`/api/me/playlists/${id}/add-all`, 'POST', token, { id }, { confirm: true }));
	const added = (await json(await route)).data;
	return { counts, added, line: app.state.entries.map((e) => e.mediaId) };
}

test('the real line add keeps what the preview promised: the cap refuses the song that does not fit', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	app.settings.setGlobal({ maxProcessesPerSinger: 1 });
	const r = await previewThenAdd(app, theo.sessionToken, id);
	expect(r.counts).toEqual({ ready: 1, needPrep: 2, cantMake: 2, already: 1, dontFit: 1 });
	expect(r.added).toMatchObject({ dontFit: 1 });
	expect(r.added.added).toHaveLength(2);
	expect(r.line).toEqual(['ready2', 'ready1', 'unmade1']);
});

test('AT-BE-08 (ENC-NGBE-007): an Add all that adds songs marks the list used; one that adds none leaves it', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	const owner = { singerId: theo.id, personId: null };
	expect(app.playlists.get(owner, id)!.lastUsedAt).toBeNull();
	await previewThenAdd(app, theo.sessionToken, id);
	const used = app.playlists.get(owner, id)!.lastUsedAt;
	expect(used).toBe(app.now());
	app.clock.at += 60_000;
	const again = await previewThenAdd(app, theo.sessionToken, id);
	expect(again.added.added).toEqual([]);
	expect(app.playlists.get(owner, id)!.lastUsedAt).toBe(used);
});

test('D-12: with no maker in the room, a held song counts as ready and the real add books it past the cap', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	app.settings.setGlobal({ maxProcessesPerSinger: 1 });
	app.maker.on = false;
	const r = await previewThenAdd(app, theo.sessionToken, id);
	const counts = { ready: 3, needPrep: 0, cantMake: 2, already: 1, dontFit: 0 };
	expect(r.counts).toEqual(counts);
	expect(r.added).toMatchObject(counts);
	expect(r.added.added).toHaveLength(3);
	expect(r.line).toEqual(['ready2', 'ready1', 'unmade1', 'unmade2']);
	// Each held song's job is filed for Theo, waiting for a maker.
	for (const m of ['unmade1', 'unmade2']) expect(app.jobs.findLive(m, 'fetch')?.singerId).toBe(theo.id);
});

test('D-43: songs per guest caps held songs too, so no maker books no more than the limit', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	app.settings.setRoom({ songsPerGuest: 3 }, app.activeRoomId);
	app.maker.on = false;
	const r = await previewThenAdd(app, theo.sessionToken, id);
	// Theo already has one waiting, so two more fit: the third held song does not.
	const counts = { ready: 3, needPrep: 0, cantMake: 2, already: 1, dontFit: 1 };
	expect(r.counts).toEqual(counts);
	expect(r.added).toMatchObject(counts);
	expect(r.line).toEqual(['ready2', 'ready1', 'unmade1']);
	expect(app.jobs.findLive('unmade2', 'fetch')).toBeNull();
});

test('D-43: a phone add past songs per guest is refused on both wires, ready song or not, and files no job', async () => {
	const app = installApp();
	const theo = guest(app, 'Theo');
	app.settings.setRoom({ songsPerGuest: 3 }, app.activeRoomId);
	app.mediaById.set('ready3', song('ready3'));
	const hub = serverHub(app as unknown as HubApp, theo.id);
	const rejects: string[] = [];
	const add = (mediaId: string) =>
		handleQueueCommand(
			{
				clientOpId: `add-${mediaId}`,
				op: {
					op: 'line.add',
					entry: { id: `t-${mediaId}`, mediaId, singerId: theo.id, status: 'queued', addedAt: T0, rotationSeq: 0 }
				}
			},
			hub,
			(e) => void (e.type === 'op:reject' && rejects.push(e.reason))
		);
	for (const m of ['ready1', 'ready2', 'ready3', 'unmade1']) add(m);
	expect(app.state.entries.map((e) => e.mediaId)).toEqual(['ready1', 'ready2', 'ready3']);
	expect(rejects).toEqual([PICK_LIMIT_REFUSAL]);
	expect(app.jobs.findLive('unmade1', 'fetch')).toBeNull();
	// At the limit, a re-add of a turn already in the line (a resend after a restart: a new op id, an empty ledger)
	// books nothing new, so it is not refused.
	handleQueueCommand(
		{
			clientOpId: 'after-restart',
			op: {
				op: 'line.add',
				entry: { id: 't-ready3', mediaId: 'ready3', singerId: theo.id, status: 'queued', addedAt: T0, rotationSeq: 0 }
			}
		},
		hub,
		(e) => void (e.type === 'op:reject' && rejects.push(e.reason))
	);
	expect(rejects).toEqual([PICK_LIMIT_REFUSAL]);
	expect(app.state.entries.map((e) => e.mediaId)).toEqual(['ready1', 'ready2', 'ready3']);
	// The D-01 wire refuses it with the spec's code.
	const op = { op: 'line.add', turnId: 't-new', songId: 'unmade1' } as LineOp;
	expect(runLineCmd('cmd-1', op, hub, { now: T0 })).toEqual({ ok: false, code: 'pick_limit' });
	// One of Theo's plays, so one more fits.
	app.state.applyQueueOp({ op: 'line.remove', id: 't-ready1' });
	expect(runLineCmd('cmd-2', op, hub, { now: T0 })).toEqual({ ok: true });
});

test('AC4: Add all, preview and add, is the owner’s only; anyone else gets 404 not_found; the add needs confirm', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	const maya = guest(app, 'Maya');
	const other = await preview(maya.sessionToken, id);
	expect([other.status, (await json(other)).code]).toEqual([404, 'not_found']);
	const add = (token: string, b: unknown) =>
		addAllRoute(event(`/api/me/playlists/${id}/add-all`, 'POST', token, { id }, b));
	const othersAdd = await add(maya.sessionToken, { confirm: true });
	expect([othersAdd.status, (await json(othersAdd)).code]).toEqual([404, 'not_found']);
	expect((await add(theo.sessionToken, {})).status).toBe(400);
});

test('#5456: the add names your place; its Undo takes the batch out in one step, or leaves the line unchanged', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	const maya = guest(app, 'Maya');
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 't-maya', mediaId: 'ready1', singerId: maya.id, status: 'queued', addedAt: T0, rotationSeq: 0 }
	});
	const r = await previewThenAdd(app, theo.sessionToken, id);
	const added: string[] = r.added.added;
	expect(added).toHaveLength(3);
	expect(r.added.place).toBe(1);
	const undo = (turnIds: unknown) =>
		undoRoute(event(`/api/me/playlists/${id}/add-all/undo`, 'POST', theo.sessionToken, { id }, { turnIds }));
	const ids = () => app.state.entries.map((e) => e.id).sort();
	const before = ids();
	// One turn that isn't Theo's: the whole batch is refused, and nothing is taken out.
	const refused = await undo([...added, 't-maya']);
	expect([refused.status, (await json(refused)).code]).toEqual([403, 'not_yours']);
	expect(ids()).toEqual(before);
	expect((await undo('t-1')).status).toBe(400);
	// The one on stage stays (#5298); a turn already gone is no failure.
	app.state.setPlayback({ currentEntryId: added[0] });
	app.clock.at += 60_000; // past the write cap the fixture spent
	expect((await undo([...added, 'gone-turn'])).status).toBe(200);
	expect(ids()).toEqual(['t-maya', 't-mine', added[0]!].sort());
});

test('#5428 slice 5: the add-all Undo takes the whole batch out in one transaction', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	const r = await previewThenAdd(app, theo.sessionToken, id);
	const added: string[] = r.added.added;
	expect(added).toHaveLength(3);
	app.clock.at += 60_000; // past the write cap the fixture spent
	const atomically = app.state.atomically.bind(app.state);
	const runs: number[] = [];
	const spy = spyOn(app.state, 'atomically').mockImplementation(<T>(run: () => T): T =>
		atomically(() => {
			const out = run();
			runs.push(added.filter((t) => !app.state.entries.some((e) => e.id === t)).length);
			return out;
		})
	);
	try {
		const res = await undoRoute(
			event(`/api/me/playlists/${id}/add-all/undo`, 'POST', theo.sessionToken, { id }, { turnIds: added })
		);
		expect(res.status).toBe(200);
	} finally {
		spy.mockRestore();
	}
	// One transaction, and all three removes ran inside it.
	expect(runs).toEqual([3]);
});

test('#5428 slice 6: an add-all Undo that throws part-way takes nothing out of the line', async () => {
	const app = installApp();
	const { theo, id } = await fixture(app);
	const r = await previewThenAdd(app, theo.sessionToken, id);
	const added: string[] = r.added.added;
	app.clock.at += 60_000; // past the write cap the fixture spent
	const before = app.state.entries;
	const apply = app.state.applyQueueOp.bind(app.state);
	let removes = 0;
	const spy = spyOn(app.state, 'applyQueueOp').mockImplementation((op, extra) => {
		if (op.op === 'line.remove' && ++removes === 2) throw new Error('part-way');
		return apply(op, extra);
	});
	const realError = console.error;
	console.error = () => {};
	try {
		const res = await undoRoute(
			event(`/api/me/playlists/${id}/add-all/undo`, 'POST', theo.sessionToken, { id }, { turnIds: added })
		);
		expect(res.status).toBe(500);
	} finally {
		spy.mockRestore();
		console.error = realError;
	}
	// The first remove ran before the throw, and is rolled back with it: all three turns are still in the line.
	expect(removes).toBe(2);
	expect(added.every((t) => app.state.entries.some((e) => e.id === t))).toBe(true);
	expect(app.state.entries).toEqual(before);
});

test('#5377: a gone seat in a full room cannot Add all its way back in past the phone cap', async () => {
	const before = process.env.ENCORE_MAX_PHONES;
	process.env.ENCORE_MAX_PHONES = '2';
	try {
		const app = installApp();
		// Ben is gone (no socket, no songs) with a playlist; Xi and Ana are here, so the room is full.
		const ben = guest(app, 'Ben');
		const id = await playlist(app, ben.sessionToken);
		await put(ben.sessionToken, id, { op: 'add', songId: 'ready1' });
		for (const name of ['Xi', 'Ana']) app.presence.connect(guest(app, name).id, app.now());
		const r = await addAllRoute(
			event(`/api/me/playlists/${id}/add-all`, 'POST', ben.sessionToken, { id }, { confirm: true })
		);
		// A turn in the line would make Ben a member (a pending song keeps a seat), and his socket would then get in.
		expect([r.status, (await json(r)).code]).toEqual([401, 'not_joined']);
		expect(app.state.entries.filter((e) => e.singerId === ben.id)).toHaveLength(0);
		expect(app.singers.bySessionToken(ben.sessionToken)).toBeNull();
	} finally {
		if (before === undefined) delete process.env.ENCORE_MAX_PHONES;
		else process.env.ENCORE_MAX_PHONES = before;
	}
});
