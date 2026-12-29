// ENC-API-041 (03 D-08): a playlist's items (add, remove, move, Undo, replayed per Idempotency-Key), the owner's only
// (DL-OWN-07), and the line add's songs-per-guest cap (D-43).
import { test, expect, afterEach } from 'bun:test';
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
import { serverHub } from '$lib/server/app';
import { handleQueueCommand } from '$lib/server/realtime/hub';
import { PICK_LIMIT_REFUSAL } from '$lib/server/realtime/queue-refusals';
import { runLineCmd, type LineOp } from '$lib/server/realtime/line-cmd';
import { POST as createRoute } from '$routes/api/me/playlists/+server';
import { PUT as itemsRoute } from '$routes/api/me/playlists/[id]/items/+server';
import { EMPTY_SONG_PROFILE, type Media, type MediaSource } from '$lib/contract';
import type { HubApp } from '$lib/server/app';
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
