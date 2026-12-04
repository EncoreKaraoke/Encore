// ENC-API-139 (D-39): Start the party (POST /api/room/start) and its start gate, One more song then end
// (POST /api/room/night/end { when: 'after-next' }), who ended it, kept across a restart and on the night, the Undo's
// auth, and a cold load of /ended (GET /api/room/ended). Through the real handlers against real repositories.
import { test, expect, afterEach } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { at } from '$test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayLog } from '$lib/server/media/play-log';
import { NightLog } from '$lib/server/nights/repository';
import { serverHub } from '$lib/server/app';
import { handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import { createPlayback } from '$lib/server/realtime/playback-cmd';
import { createSigner } from '$lib/server/signed-token';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import {
	END_UNDO_MS,
	checkEndAfter,
	endAfterView,
	endedView,
	partyStarted,
	settleNightEnd
} from '$lib/server/nights/night-end';
import { ENDED_FOR_MS } from '$lib/server/nights/ended';
import { POST as start } from '$routes/api/room/start/+server';
import { DELETE as undo, POST as end } from '$routes/api/room/night/end/+server';
import { GET as ended } from '$routes/api/room/ended/+server';
import { isEndNightRequest, type EndedView } from '$lib/contract/night';
import { EMPTY_SONG_PROFILE, type ApiError, type ApiOk, type Media, type QueueEntry } from '$lib/contract';
import type { RoomSnapshot, Slot } from '$lib/contract/state';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const iso = (ms: number) => new Date(ms).toISOString();

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

function installApp(db = migratedDb()) {
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const clock = { now: T0 };
	let changes = 0;
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		playLog: new PlayLog(db),
		nights: new NightLog(db),
		plays: { onNowPlaying: () => {} },
		mediaById: new Map(['m1', 'm2', 'm3'].map((id) => [id, media(id)])),
		publish: () => {},
		roomChanged: () => void changes++,
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room, clock, changes: () => changes };
}
type App = ReturnType<typeof installApp>['app'];

function jar(token?: string) {
	const values = new Map<string, string>(token ? [[SESSION_COOKIE, token]] : []);
	return {
		get: (name: string) => values.get(name),
		set: (name: string, value: string) => void values.set(name, value),
		delete: (name: string) => void values.delete(name)
	};
}
function event(cookies: ReturnType<typeof jar>, method: string, path: string, body?: unknown) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return { request, url, params: {}, route: { id: null }, getClientAddress: () => '192.168.1.50', cookies } as never;
}
const startAs = (c: ReturnType<typeof jar>, body?: unknown) => start(event(c, 'POST', '/api/room/start', body));
const endAs = (c: ReturnType<typeof jar>, body?: unknown) => end(event(c, 'POST', '/api/room/night/end', body));
const undoAs = (c: ReturnType<typeof jar>) => undo(event(c, 'DELETE', '/api/room/night/end'));
const endedAs = (c: ReturnType<typeof jar>) => ended(event(c, 'GET', '/api/room/ended'));

function joined(app: App, name: string, slot: Slot = 1) {
	const s = app.singers.create(name, slot, T0, app.activeRoomId);
	return { id: s.id, cookies: jar(s.sessionToken) };
}
/** Maya's, Theo's and Jo's turns in that order, all ready. */
function line(app: App) {
	const people = [joined(app, 'Maya Lee', 1), joined(app, 'Theo', 2), joined(app, 'Jo', 3)];
	app.state.hydrate(
		people.map((s, i): QueueEntry => ({
			id: `e-${i}`,
			mediaId: `m${i + 1}`,
			singerId: s.id,
			status: 'queued',
			rotationSeq: i,
			addedAt: i + 1
		})),
		null
	);
	return people;
}
const hub = (app: App) => serverHub(app as never);
async function ok<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	return ((await res.json()) as ApiOk<T>).data;
}
async function refused(res: Response, status: number, code: ApiError['code']) {
	expect(res.status).toBe(status);
	expect(((await res.json()) as ApiError).code).toBe(code);
}
/** A song this singer sang earlier tonight, so the night has a row (app.ts writes it in the running server). */
function sang(app: App, singerId: string, mediaId: string) {
	app.nights.record(
		{
			roomId: app.activeRoomId,
			singerId,
			personId: null,
			mediaId,
			entryId: `sung-${mediaId}`,
			startedAt: T0 - 600_000,
			endedAt: T0 - 400_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
}
/** The turn on stage finishes, and the room's broadcast check runs, as ws/room.ts runs it after each burst. */
function finish(app: App, entryId: string) {
	handleTelemetry({ entryId, positionSec: 200, ended: true }, hub(app));
	checkEndAfter(app as never, () => {});
}

test('Start the party: 200 { startedAt }, rooms.started_at set, the room told; a second start is 409 stale', async () => {
	const { app, room, changes } = installApp();
	const ana = joined(app, 'Ana');
	expect(partyStarted(app as never)).toBe(false);
	expect(await ok(await startAs(ana.cookies, {}))).toEqual({ startedAt: iso(T0) });
	expect(app.rooms.startedAt(room.id)).toBe(T0);
	expect(changes()).toBe(1);
	const again = await startAs(joined(app, 'Theo', 2).cookies);
	await refused(again, 409, 'stale');
	expect(app.rooms.startedAt(room.id)).toBe(T0);
});

test('Start the party is joined, not canRoom: a guest starts it under every lock; no cookie is 401; a body is {}', async () => {
	const { app, room } = installApp();
	const host = joined(app, 'Hana');
	app.rooms.takeHost(room.id, host.id, T0);
	app.rooms.setHostLocks(room.id, ['night', 'playback', 'skip'], true);
	await refused(await startAs(jar()), 401, 'not_joined');
	await refused(await startAs(joined(app, 'Gus', 2).cookies, { now: true }), 400, 'bad_request');
	await ok(await startAs(joined(app, 'Gus2', 3).cookies));
});

test('the start gate: before Start nothing starts and every playback op is refused starting; after it, they run', async () => {
	const { app } = installApp();
	const [maya] = line(app);
	reconcileOnReady(hub(app));
	expect(app.state.playback.currentEntryId).toBeNull();
	const playback = createPlayback(
		createSigner(undefined, () => T0),
		() => T0
	);
	const deps = serverHub(app as never, maya!.id);
	for (const op of [{ op: 'play.pause' }, { op: 'play.resume' }, { op: 'play.skip', turnId: 'e-0' }] as const)
		expect(playback.run(op, deps)).toEqual({ ok: false, code: 'starting' });

	await ok(await startAs(maya!.cookies));
	// The first turn in line starts under the normal rules.
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: true });
	expect(playback.run({ op: 'play.pause' }, serverHub(app as never, maya!.id))).toMatchObject({ ok: true });
	expect(app.state.playback.isPlaying).toBe(false);
});

test('room.patch { started } and { endAfter } are coalesced patches; room.ended stays its own delta', () => {
	const snapshot = JSON.parse(readFileSync(joinPath(at('tests/fixtures/party'), 'duet.json'), 'utf8'))
		.snapshot as RoomSnapshot;
	const prev: RoomSnapshot = { ...snapshot, room: { ...snapshot.room, started: false, endAfter: null, ended: null } };
	const endAfter = { turnId: 'e-1', by: { singerId: 's1' }, at: iso(T0) };
	const next: RoomSnapshot = { ...prev, room: { ...prev.room, started: true, endAfter } };
	expect(diffSnapshots(prev, next)).toEqual([{ type: 'room.patch', patch: { started: true, endAfter } }]);
});

test('One more song, then end: the first waiting turn (never the one on stage) is the last song; its end ends the night', async () => {
	const { app } = installApp();
	const [maya, theo] = line(app);
	await ok(await startAs(maya!.cookies));
	expect(app.state.playback.currentEntryId).toBe('e-0');
	checkEndAfter(app as never, () => {});

	const data = await ok(await endAs(theo!.cookies, { when: 'after-next' }));
	expect(data).toEqual({ when: 'after-next', endAfter: { turnId: 'e-1', by: { singerId: theo!.id }, at: iso(T0) } });
	await refused(await endAs(maya!.cookies, { when: 'after-next' }), 409, 'stale');

	finish(app, 'e-0');
	// Maya's song ended: Theo's, the last song, is on now; the night goes on.
	expect(app.state.playback.currentEntryId).toBe('e-1');
	expect(endedView(app as never)).toBeNull();
	checkEndAfter(app as never, () => {});

	finish(app, 'e-1');
	// The last song ended: Jo's does not start, and the night is ended by the person who asked for it.
	expect(app.state.playback.currentEntryId).toBeNull();
	expect(endedView(app as never)).toMatchObject({ at: iso(T0), by: { singerId: theo!.id } });
	expect(endAfterView(app as never)).toBeNull();
});

test('One more song: a last song taken out of the line hands it to the next turn; an empty line ends at once', async () => {
	const { app } = installApp();
	const [maya, theo] = line(app);
	await ok(await startAs(maya!.cookies));
	await ok(await endAs(theo!.cookies, { when: 'after-next' }));
	app.state.applyQueueOp({ op: 'line.remove', id: 'e-1' });
	checkEndAfter(app as never, () => {});
	expect(endAfterView(app as never)?.turnId).toBe('e-2');
	app.state.applyQueueOp({ op: 'line.remove', id: 'e-2' });
	checkEndAfter(app as never, () => {});
	expect(endedView(app as never)?.by).toEqual({ singerId: theo!.id });
});

test('One more song takes the first turn in the line phones see (by rotationSeq), not the first one stored', async () => {
	const { app } = installApp();
	const [maya, theo, jo] = [joined(app, 'Maya', 1), joined(app, 'Theo', 2), joined(app, 'Jo', 3)];
	const turn = (id: string, singerId: string, rotationSeq: number): QueueEntry => ({
		id,
		mediaId: 'm1',
		singerId,
		status: 'queued',
		rotationSeq,
		addedAt: rotationSeq + 1
	});
	app.state.hydrate([turn('a', maya.id, 0), turn('late', jo.id, 5), turn('soon', theo.id, 1)], null);
	await ok(await startAs(maya.cookies));
	const data = await ok<{ endAfter: { turnId: string } }>(await endAs(maya.cookies, { when: 'after-next' }));
	expect(data.endAfter.turnId).toBe('soon');
});

test('One more song with nothing waiting is 409 stale; a bad when is 400', async () => {
	const { app } = installApp();
	const ana = joined(app, 'Ana');
	await ok(await startAs(ana.cookies));
	const res = await endAs(ana.cookies, { when: 'after-next' });
	expect(res.status).toBe(409);
	expect(await res.json()).toMatchObject({ code: 'stale', detail: { reason: 'nothing-waiting' } });
	await refused(await endAs(ana.cookies, { when: 'later' }), 400, 'bad_request');
	expect(isEndNightRequest({})).toBe(true);
	expect(isEndNightRequest({ when: 'now', extra: 1 })).toBe(false);
});

test('DELETE cancels a pending One more song: the asker or canRoom(night) may; a guest under a night lock may not', async () => {
	const { app, room } = installApp();
	const [maya, theo] = line(app);
	await ok(await startAs(maya!.cookies));
	app.rooms.takeHost(room.id, maya!.id, T0);
	await ok(await endAs(maya!.cookies, { when: 'after-next' }));
	app.rooms.setHostLocks(room.id, ['night']);
	await refused(await undoAs(theo!.cookies), 403, 'forbidden');
	expect(await ok(await undoAs(maya!.cookies))).toEqual({});
	expect(endAfterView(app as never)).toBeNull();
	// Nothing ended by accident: the stage plays on.
	expect(endedView(app as never)).toBeNull();
	expect(app.state.playback.currentEntryId).toBe('e-0');
});

test('who ended it survives a restart, and goes on the night at the close', async () => {
	const { app, room, clock } = installApp();
	const [maya] = line(app);
	sang(app, maya!.id, 'm1');
	await ok(await startAs(maya!.cookies));
	await ok(await endAs(maya!.cookies, {}));
	// A new process over the same database: the row names who ended it.
	const { app: after } = installApp(app.db);
	(after as { now: () => number }).now = () => clock.now;
	expect(endedView(after as never)?.by).toEqual({ singerId: maya!.id });
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(after as never);
	const night = after.nights.lastClosed({ singerId: maya!.id }, null, 0)!;
	expect(night).toMatchObject({ endedBySingerId: maya!.id, endedByPersonId: null, roomId: room.id });
});

test('cold /ended: inside the window the live end, with Undo; after it the night record; 12 h on, 404', async () => {
	const { app, clock } = installApp();
	const [maya, theo, jo] = line(app);
	await refused(await endedAs(jar()), 404, 'not_found');
	sang(app, maya!.id, 'm1');
	await ok(await startAs(maya!.cookies));
	await ok(await endAs(theo!.cookies, {}));

	const live = await ok<EndedView>(await endedAs(theo!.cookies));
	expect(live).toMatchObject({ by: { singerId: theo!.id }, byMe: true, byFirstName: 'Theo' });
	expect(live.undoUntil).toBe(iso(T0 + END_UNDO_MS));

	clock.now = T0 + END_UNDO_MS + 1;
	settleNightEnd(app as never);
	const cold = await ok<EndedView>(await endedAs(maya!.cookies));
	expect(cold).toMatchObject({ by: { singerId: theo!.id }, byMe: false, byFirstName: 'Theo', undoUntil: null });
	expect(cold.kept).toBe(false);
	// Maya sang tonight; her own song is hers, and the night's totals come from its record.
	expect(cold.tonight.map((p) => p.songId)).toEqual(['m1']);
	expect(cold.recap.songs).toBe(1);
	// Jo was in the room before it closed, though she never sang: S-07 is hers too, with no songs of her own.
	expect((await ok<EndedView>(await endedAs(jo!.cookies))).tonight).toEqual([]);

	clock.now = T0 + END_UNDO_MS + ENDED_FOR_MS + 1;
	await refused(await endedAs(maya!.cookies), 404, 'not_found');
});

test('Start the party while the night is ending is 410 room_ended', async () => {
	const { app } = installApp();
	const ana = joined(app, 'Ana');
	await ok(await endAs(ana.cookies, {}));
	await refused(await startAs(ana.cookies), 410, 'room_ended');
});
