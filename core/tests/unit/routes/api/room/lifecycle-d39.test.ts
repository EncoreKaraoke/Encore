// ENC-API-139 (D-39): the party lifecycle. Start the party (H-03) and its hold on playback, One more song then end
// (H-09), Undo and cancel by their maker or `night`, who ended it on the room's row and the night's, and a cold
// GET /api/room/ended (S-07) from the night record.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, unstartParty } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { serverHub } from '$lib/server/app';
import { handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import { createPlayback } from '$lib/server/realtime/playback-cmd';
import { createSigner } from '$lib/server/signed-token';
import {
	END_UNDO_MS,
	endAfterView,
	endedView,
	partyStarted,
	settleEndAfter,
	settleNightEnd,
	stageHeld
} from '$lib/server/nights/night-end';
import { ENDED_FOR_MS } from '$lib/server/nights/ended-view';
import { guardRoute, routeFacts } from '$lib/server/route-guard';
import { doJoin, roomFull, roomMembership } from '$lib/server/singers/join';
import { POST as start } from '$routes/api/room/start/+server';
import { DELETE as undo, POST as end } from '$routes/api/room/night/end/+server';
import { GET as ended } from '$routes/api/room/ended/+server';
import { GET as history } from '$routes/api/room/history/+server';
import { GET as me } from '$routes/api/me/+server';
import { GET as tonight } from '$routes/api/me/nights/tonight/+server';
import { roomCallerOf } from '$lib/server/http/caller';
import { shelfSourceFor } from '$lib/server/shelves/service';
import { EMPTY_SONG_PROFILE, type ApiError, type ApiOk, type Media, type QueueEntry } from '$lib/contract';
import type { EndedView } from '$lib/contract/night';
import type { Slot } from '$lib/contract/state';
import { routeEvent } from '../../../server/http/route-event';
import type { RoomNotice } from '$lib/contract/socket';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import type { HubApp } from '$lib/server/app';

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
	title: `Song ${id}`,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

/** `started`: past H-03's Start the party, as every test but the start's own (the hold is always on, CLN-001). */
function installApp(db = migratedDb(), started = true) {
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	if (started) rooms.start(room.id, T0);
	const clock = { now: T0 };
	const notices: RoomNotice[] = [];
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
		serverHub: (actor?: string) => serverHub(app as unknown as HubApp, actor),
		outbox: { ...quietOutbox(), roomChanged: (...n: RoomNotice[]) => void notices.push(...n) },
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room, clock, notices };
}
type App = ReturnType<typeof installApp>['app'];

/** The guard's facts for these cookies, with the caller the hook would put on `locals`. */
const facts = (cookies: ReturnType<typeof jar>, path: string, locals = {}) =>
	routeFacts(routeEvent({ cookies, locals: locals as App.Locals }), path);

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
		body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
	});
	return routeEvent({
		request,
		url,
		params: {},
		route: { id: null },
		getClientAddress: () => '192.168.1.50',
		cookies
	}) as never;
}
function joined(app: App, name: string, slot: Slot = 1) {
	const s = app.singers.create(name, slot, T0, app.activeRoomId);
	return { id: s.id, cookies: jar(s.sessionToken) };
}
const hub = (app: App) => serverHub(app as never);
async function ok<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	return ((await res.json()) as ApiOk<T>).data;
}
const refusal = async (res: Response) => [res.status, ((await res.json()) as ApiError).code];

/** Three turns waiting, one per singer. */
function line(app: App) {
	const people = [joined(app, 'Maya', 1), joined(app, 'Theo', 2), joined(app, 'Ana', 3)];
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
const ending = '/api/room/night/end';

test('POST /api/room/start: joined only, {} or no body, once; a second is 409 stale and changes nothing', async () => {
	const { app, room } = installApp(undefined, false);
	const ana = joined(app, 'Ana');
	expect(await refusal(await start(event(jar(), 'POST', '/api/room/start', {})))).toEqual([401, 'not_joined']);
	for (const bad of [{ now: true }, [], 'null', '{'])
		expect(await refusal(await start(event(ana.cookies, 'POST', '/api/room/start', bad)))).toEqual([
			400,
			'bad_request'
		]);
	expect(app.rooms.startedAt(room.id)).toBeNull();
	expect(await ok(await start(event(ana.cookies, 'POST', '/api/room/start')))).toEqual({ startedAt: iso(T0) });
	expect(partyStarted(app as never)).toBe(true);
	app.now = () => T0 + 5;
	expect(await refusal(await start(event(ana.cookies, 'POST', '/api/room/start', {})))).toEqual([409, 'stale']);
	expect(app.rooms.startedAt(room.id)).toBe(T0);
});

test('the start gate: before Start the party nothing goes on stage and every playback op is starting/not-started', async () => {
	const { app, room } = installApp(undefined, false);
	const [maya] = line(app);
	const held = hub(app);
	reconcileOnReady(held);
	expect(app.state.playback.currentEntryId).toBeNull();
	const playback = createPlayback(createSigner(), () => T0);
	const ops = [
		{ op: 'play.pause' },
		{ op: 'play.resume' },
		{ op: 'play.restart' },
		{ op: 'play.seek', turnId: 'e-0', toSec: 10 },
		{ op: 'play.skip', turnId: 'e-0' },
		{ op: 'play.end-mine', turnId: 'e-0' }
	] as const;
	for (const op of ops)
		expect(playback.run(op as never, { ...held, actorSingerId: maya!.id }), op.op).toEqual({
			ok: false,
			code: 'starting',
			detail: { reason: 'not-started' }
		});
	// Start the party: the first turn starts under the normal rules, and the ops are the turn's again.
	await ok(await start(event(maya!.cookies, 'POST', '/api/room/start')));
	expect(app.rooms.startedAt(room.id)).toBe(T0);
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: true });
	expect(playback.run({ op: 'play.pause' }, { ...held, actorSingerId: maya!.id })).toMatchObject({ ok: true });
	// CLN-001: the hold is always on, with no preview flag: a room not yet started holds the stage.
	unstartParty(app.db, room.id);
	expect(partyStarted(app as never)).toBe(false);
	expect(stageHeld(app as never)).toBe(true);
});

test('One more song: endAfter is the first waiting turn, never the one on stage; nothing waiting is 409 stale', async () => {
	const { app } = installApp();
	const [maya] = line(app);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	expect(app.state.playback.currentEntryId).toBe('e-0');
	const data = await ok<unknown>(await end(event(maya!.cookies, 'POST', ending, { when: 'after-next' })));
	const endAfter = { turnId: 'e-1', by: { singerId: maya!.id }, at: iso(T0) };
	expect(data).toEqual({ when: 'after-next', endAfter });
	expect(endAfterView(app as never)).toEqual(endAfter);
	expect(endedView(app as never)).toBeNull();
	// Already ending after the next song: stale.
	expect(await refusal(await end(event(maya!.cookies, 'POST', ending, { when: 'after-next' })))).toEqual([
		409,
		'stale'
	]);

	const { app: empty } = installApp();
	const jo = joined(empty, 'Jo');
	expect(await refusal(await end(event(jo.cookies, 'POST', ending, { when: 'after-next' })))).toEqual([409, 'stale']);
});

test('One more song: when its turn finishes the night ends by itself, named for who asked, and nothing else starts', async () => {
	const { app, room, notices } = installApp();
	const [maya, theo] = line(app);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	await ok(await end(event(theo!.cookies, 'POST', ending, { when: 'after-next' })));
	expect(notices.map((n) => n.key)).not.toContain('notice.endNight');
	// Maya's song ends: Theo's (the last song) starts.
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBe('e-1');
	expect(endedView(app as never)).toBeNull();
	// Theo's ends: Ana's waits, and the night is ended by Theo.
	handleTelemetry({ entryId: 'e-1', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBeNull();
	expect(endedView(app as never)).toEqual({
		at: iso(T0),
		undoUntil: iso(T0 + END_UNDO_MS),
		by: { singerId: theo!.id }
	});
	// The TV's "Theo ended the night" (T-12), once (#5311).
	expect(notices.filter((n) => n.key === 'notice.endNight')).toEqual([
		{ key: 'notice.endNight', by: { singerId: theo!.id }, at: iso(T0) }
	]);
	expect(app.rooms.endAfter(room.id)).toBeNull();
	expect(app.state.entries.find((e) => e.id === 'e-2')?.status).toBe('queued');
	// Theo asked, so Maya (not the asker, no lock) may still take it back.
	expect(await ok(await undo(event(maya!.cookies, 'DELETE', ending)))).toEqual({});
});

test("One more song (#5743): its asker's phone deleted, the request stays, naming nobody, and still ends the night", async () => {
	const { app, room } = installApp();
	const [, , ana] = line(app);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	await ok(await end(event(ana!.cookies, 'POST', ending, { when: 'after-next' })));
	app.singers.delete(ana!.id);
	expect(app.rooms.endAfter(room.id)).toMatchObject({ turnId: 'e-1', bySingerId: null });
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	handleTelemetry({ entryId: 'e-1', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBeNull();
	expect(endedView(app as never)?.by).toEqual({ singerId: '' });
	expect(app.rooms.endedBy(room.id)).toBeNull();
});

test('One more song (#2548): a restart while its turn is on stage still ends the night when that turn ends', async () => {
	const { app, room } = installApp();
	const [maya] = line(app);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	await ok(await end(event(maya!.cookies, 'POST', ending, { when: 'after-next' })));
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBe('e-1');
	// The box restarts with Theo's song on stage: a new app over the same database, the line and stage as they were.
	const { app: after } = installApp(app.db);
	after.state.hydrate(app.state.entries, app.state.playback);
	expect(after.rooms.endAfter(room.id)?.turnId).toBe('e-1');
	handleTelemetry({ entryId: 'e-1', positionSec: 200, ended: true }, hub(after));
	// The night ends after it, by Maya, and Ana's turn never starts.
	expect(after.state.playback.currentEntryId).toBeNull();
	expect(endedView(after as never)?.by).toEqual({ singerId: maya!.id });
	expect(after.rooms.endAfter(room.id)).toBeNull();
	expect(after.state.entries.find((e) => e.id === 'e-2')?.status).toBe('queued');
});

test('One more song: its turn removed moves it to the next; the line emptied ends the night at once', async () => {
	const { app, room } = installApp();
	const [maya] = line(app);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	await ok(await end(event(maya!.cookies, 'POST', ending, { when: 'after-next' })));
	app.state.applyQueueOp({ op: 'line.remove', id: 'e-1' });
	settleEndAfter(app as never);
	expect(app.rooms.endAfter(room.id)?.turnId).toBe('e-2');
	app.state.applyQueueOp({ op: 'line.remove', id: 'e-2' });
	settleEndAfter(app as never);
	expect(app.rooms.endAfter(room.id)).toBeNull();
	expect(endedView(app as never)?.by).toEqual({ singerId: maya!.id });
});

test('One more song (#5307): a stepped-out or picking turn is passed over, as the player passes it', async () => {
	const { app, room } = installApp();
	const [maya] = line(app);
	// Theo stepped out (D-37): his turn keeps its song but no place, so Ana's is the next song.
	app.state.hydrate(
		app.state.entries.map((e) => (e.id === 'e-1' ? { ...e, outAt: T0 } : e)),
		null
	);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	await ok(await end(event(maya!.cookies, 'POST', ending, { when: 'after-next' })));
	expect(app.rooms.endAfter(room.id)?.turnId).toBe('e-2');
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBe('e-2');
	handleTelemetry({ entryId: 'e-2', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBeNull();
	expect(endedView(app as never)?.by).toEqual({ singerId: maya!.id });

	// A target that goes to picking (its song failed) moves on to the next turn that can play.
	const { app: later, room: laterRoom } = installApp();
	const [jo] = line(later);
	handlePlayerCommand({ cmd: 'play' }, hub(later));
	await ok(await end(event(jo!.cookies, 'POST', ending, { when: 'after-next' })));
	later.state.applyQueueOp({ op: 'status', id: 'e-1', status: 'picking' });
	settleEndAfter(later as never);
	expect(later.rooms.endAfter(laterRoom.id)?.turnId).toBe('e-2');
});

test('One more song (#5229): its turn moved behind another before it starts moves it to the new first turn', async () => {
	const { app, room } = installApp();
	const [maya] = line(app);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	await ok(await end(event(maya!.cookies, 'POST', ending, { when: 'after-next' })));
	expect(app.rooms.endAfter(room.id)?.turnId).toBe('e-1');
	// Theo's Wait a turn puts Ana's first: hers is the one more song now, and only it plays before the night ends.
	app.state.applyQueueOp({ op: 'line.let-others-first', id: 'e-1', toIdx: 1 });
	settleEndAfter(app as never);
	expect(app.rooms.endAfter(room.id)?.turnId).toBe('e-2');
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBe('e-2');
	// On stage it stays the one more song, though Theo's is first in the line now.
	settleEndAfter(app as never);
	expect(app.rooms.endAfter(room.id)?.turnId).toBe('e-2');
	handleTelemetry({ entryId: 'e-2', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBeNull();
	expect(endedView(app as never)?.by).toEqual({ singerId: maya!.id });
});

test('DELETE: cancels a pending One more song and the night goes on; its maker or `night` only, else 403', async () => {
	const { app, room } = installApp();
	const [maya, theo] = line(app);
	await ok(await end(event(maya!.cookies, 'POST', ending, { when: 'after-next' })));
	app.rooms.takeHost(room.id, maya!.id, T0);
	app.rooms.setHostLocks(room.id, ['night']);
	expect(await refusal(await undo(event(theo!.cookies, 'DELETE', ending)))).toEqual([403, 'forbidden']);
	expect(await refusal(await undo(event(maya!.cookies, 'DELETE', ending, { x: 1 })))).toEqual([400, 'bad_request']);
	expect(await ok(await undo(event(maya!.cookies, 'DELETE', ending)))).toEqual({});
	expect(app.rooms.endAfter(room.id)).toBeNull();
	expect(endedView(app as never)).toBeNull();
	// Nothing left to undo or cancel.
	expect(await refusal(await undo(event(maya!.cookies, 'DELETE', ending)))).toEqual([410, 'undo_expired']);
});

test('POST /night/end refuses a body that is not { when?: now | after-next } with 400 and ends nothing', async () => {
	const { app, room } = installApp();
	const ana = joined(app, 'Ana');
	for (const bad of [{ when: 'later' }, { when: 'now', x: 1 }, [], '"now"'])
		expect(await refusal(await end(event(ana.cookies, 'POST', ending, bad))), JSON.stringify(bad)).toEqual([
			400,
			'bad_request'
		]);
	expect(app.rooms.endedAt(room.id)).toBeNull();
	await ok(await end(event(ana.cookies, 'POST', ending, { when: 'now' })));
});

test('Start inside End the night’s window is 410 room_ended; the close clears started_at for the next party', async () => {
	const { app, room, clock } = installApp(undefined, false);
	const ana = joined(app, 'Ana');
	await ok(await start(event(ana.cookies, 'POST', '/api/room/start')));
	await ok(await end(event(ana.cookies, 'POST', ending)));
	expect(await refusal(await start(event(ana.cookies, 'POST', '/api/room/start')))).toEqual([410, 'room_ended']);
	let cleared = 0;
	app.outbox.tvHoldsClear = () => void cleared++;
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	expect(app.rooms.startedAt(room.id)).toBeNull();
	// The TV's waiting cards go with the night (the #2677 review).
	expect(cleared).toBe(1);
});

function sang(app: App, roomId: string, singerId: string, entryId: string, at: number) {
	app.nights.record(
		{
			roomId,
			singerId,
			personId: null,
			mediaId: 'm1',
			entryId,
			startedAt: at,
			endedAt: at + 200_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
}

test('GET /api/room/ended: inside the window with undoUntil, then from the night record, after a restart too', async () => {
	const { app, room, clock } = installApp();
	const maya = joined(app, 'Maya Lee', 1);
	const theo = joined(app, 'Theo', 2);
	sang(app, room.id, theo.id, 'earlier', T0 - 600_000);
	expect(await refusal(await ended(event(jar(), 'GET', '/api/room/ended')))).toEqual([404, 'not_found']);
	await ok(await end(event(maya.cookies, 'POST', ending)));

	const mine = await ok<EndedView>(await ended(event(maya.cookies, 'GET', '/api/room/ended')));
	expect(mine).toMatchObject({ at: iso(T0), undoUntil: iso(T0 + END_UNDO_MS), byMe: true, byFirstName: 'Maya' });
	const theirs = await ok<EndedView>(await ended(event(theo.cookies, 'GET', '/api/room/ended')));
	expect(theirs).toMatchObject({ byMe: false, by: { singerId: maya.id }, kept: false });
	expect(theirs.tonight).toHaveLength(1);

	// The window passes and the night closes; a new process over the same database still answers.
	clock.now = T0 + END_UNDO_MS + 1;
	settleNightEnd(app as never);
	const { app: after } = installApp(app.db);
	(after as { now: () => number }).now = () => clock.now;
	const cold = await ok<EndedView>(await ended(event(theo.cookies, 'GET', '/api/room/ended')));
	expect(cold).toMatchObject({
		at: iso(T0),
		undoUntil: null,
		by: { singerId: maya.id },
		byMe: false,
		byFirstName: 'Maya'
	});
	expect(cold.recap).toMatchObject({ songs: 1, singers: 1 });
	expect(cold.tonight.map((t) => t.songId)).toEqual(['m1']);
	expect(after.nights.lastClosed(room.id, 0)?.by).toEqual({ singerId: maya.id });

	// Someone who joined after it ended was not in it; and 12 h on it is gone.
	const late = after.singers.create('Jo', 4, clock.now, room.id);
	expect(await refusal(await ended(event(jar(late.sessionToken), 'GET', '/api/room/ended')))).toEqual([
		404,
		'not_found'
	]);
	(after as { now: () => number }).now = () => T0 + ENDED_FOR_MS + 1;
	expect(await refusal(await ended(event(theo.cookies, 'GET', '/api/room/ended')))).toEqual([404, 'not_found']);
});

test('GET /api/room/ended: a night ended before its first song still answers after the window, under its own id', async () => {
	const { app, room, clock } = installApp();
	const maya = joined(app, 'Maya Lee', 1);
	const theo = joined(app, 'Theo', 2);
	const named = app.nights.nightOf(room.id, T0);
	await ok(await end(event(maya.cookies, 'POST', ending)));
	clock.now = T0 + END_UNDO_MS + 1;
	settleNightEnd(app as never);
	const cold = await ok<EndedView>(await ended(event(theo.cookies, 'GET', '/api/room/ended')));
	expect(cold).toMatchObject({ nightId: named, at: iso(T0), byMe: false, byFirstName: 'Maya', tonight: [] });
	expect(cold.recap).toMatchObject({ songs: 0 });
	expect((await ok<EndedView>(await ended(event(maya.cookies, 'GET', '/api/room/ended')))).byMe).toBe(true);

	// The next party's first song starts a night of its own, and ending that one leaves the first as it was.
	sang(app, room.id, theo.id, 'next', clock.now + 1_000);
	expect(app.nights.currentNight(room.id, clock.now + 300_000)).not.toBe(named);
	const second = clock.now + 400_000;
	app.nights.close(room.id, second, { singerId: theo.id });
	expect(app.nights.lastClosed(room.id, 0)).toMatchObject({ closedAt: second, by: { singerId: theo.id } });
	expect(app.nights.lastClosed(room.id, 0)?.id).not.toBe(named);
	expect(app.nights.closedBefore(room.id, second)).toBe(T0);
});

test('GET /api/room/ended: a guest of an earlier party, cookie still held, reads no night they were not in', async () => {
	const { app, room, clock } = installApp();
	// Gus and Ana joined three days ago. Gus never came back; Ana came back tonight and cheered Theo's song.
	const days = T0 - 3 * 24 * 3_600_000;
	const gus = app.singers.create('Gus', 5, days, room.id);
	const ana = app.singers.create('Ana', 3, days, room.id);
	const theo = joined(app, 'Theo', 2);
	app.nights.record(
		{
			roomId: room.id,
			singerId: theo.id,
			personId: null,
			mediaId: 'm1',
			entryId: 'tonight',
			startedAt: T0 - 600_000,
			endedAt: T0 - 400_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map([[ana.id, { by: { singerId: ana.id }, at: T0 - 500_000 }]]) }
	);
	await ok(await end(event(theo.cookies, 'POST', ending)));
	const status = async (token: string) => (await ended(event(jar(token), 'GET', '/api/room/ended'))).status;

	// Inside the window, then after the close: Gus never; Theo (sang) and Ana (cheered) always.
	for (const at of [T0, T0 + END_UNDO_MS + 1]) {
		clock.now = at;
		settleNightEnd(app as never);
		expect([await status(gus.sessionToken), await status(ana.sessionToken)], iso(at)).toEqual([404, 200]);
		expect(await status(theo.cookies.get(SESSION_COOKIE)!), iso(at)).toBe(200);
	}
});

test('AR-31: a turn held for a new pick after its song failed (picking) keeps /turn open, as queued does', () => {
	const { app } = installApp();
	const [maya, theo] = line(app);
	app.state.hydrate(
		app.state.entries.map((e) => (e.singerId === maya!.id ? { ...e, status: 'picking' as const } : e)),
		null
	);
	expect(facts(maya!.cookies, '/turn').hasTurn).toBe(true);
	expect(facts(theo!.cookies, '/turn').hasTurn).toBe(true);
	app.state.hydrate(
		app.state.entries.map((e) => ({ ...e, status: 'done' as const })),
		null
	);
	expect(facts(maya!.cookies, '/turn').hasTurn).toBe(false);
});

test('AR-31 (S-07): /ended renders after the close for a night you were in; the room routes go on as a new party', async () => {
	const { app, room, clock } = installApp();
	const maya = joined(app, 'Maya', 1);
	const theo = joined(app, 'Theo', 2);
	sang(app, room.id, theo.id, 'earlier', T0 - 600_000);
	await ok(await end(event(maya.cookies, 'POST', ending)));
	expect(facts(theo.cookies, '/search').ended, 'inside the window').toBe(true);
	clock.now = T0 + END_UNDO_MS + 1;
	expect(facts(theo.cookies, '/ended').ended, 'closed, and Theo was in it').toBe(true);
	expect(facts(theo.cookies, '/search').ended, 'the room goes on').toBe(false);
	const late = app.singers.create('Jo', 4, clock.now, room.id);
	expect(facts(jar(late.sessionToken), '/ended').ended, 'joined after it closed').toBe(false);
	const fixture = { fixtureEnded: { ended: null, meName: null } };
	expect(facts(jar(), '/ended', fixture).ended, "a fixture's ended room").toBe(true);
});

test('#4740: after the close, last night’s seat is not joined, so the guard opens Join again instead of the room', async () => {
	const { app, room, clock } = installApp();
	const maya = joined(app, 'Maya', 1);
	const theo = joined(app, 'Theo', 2);
	clock.now = T0 + 60_000;
	await ok(await end(event(maya.cookies, 'POST', ending)));
	const go = (path: string) => guardRoute(path, facts(theo.cookies, path));
	expect(go('/join'), 'inside the Undo window Theo is still in').toBe('/');
	clock.now += END_UNDO_MS + 1;
	expect(go('/join'), 'Join again renders').toBeNull();
	expect(go('/search'), 'the room sends him to Join').toBe('/join');
	expect(go('/ended'), 'his night still shows').toBeNull();
	const jo = app.singers.create('Jo', 4, clock.now, room.id);
	expect(guardRoute('/search', facts(jar(jo.sessionToken), '/search')), 'a singer of tonight').toBeNull();
});

test('#5033: after the close, last night’s seat is no one to songs/*, the shelves, history, tonight and GET /api/me', async () => {
	const { app, room, clock } = installApp();
	const maya = joined(app, 'Maya', 1);
	const theo = joined(app, 'Theo', 2);
	clock.now = T0 + 60_000;
	await ok(await end(event(maya.cookies, 'POST', ending)));
	const gates = async (cookies: ReturnType<typeof jar>) => {
		const caller = () => (event(cookies, 'GET', '/api/me') as unknown as { locals: App.Locals }).locals.caller;
		return {
			me: (await me(event(cookies, 'GET', '/api/me'))).status,
			history: (await history(event(cookies, 'GET', '/api/room/history'))).status,
			tonight: (await tonight(routeEvent(event(cookies, 'GET', '/api/me/nights/tonight') as object) as never)).status,
			songs: roomCallerOf(caller()) !== null,
			shelves: shelfSourceFor(app as never, caller()) !== null
		};
	};
	expect(await gates(theo.cookies), 'inside the Undo window Theo is still in').toMatchObject({
		me: 200,
		tonight: 200,
		songs: true
	});
	clock.now += END_UNDO_MS + 1;
	// The Undo window's own timer closes the night.
	settleNightEnd(app as never);
	const closed = { me: 401, history: 401, tonight: 401, songs: false, shelves: false };
	expect(await gates(theo.cookies)).toEqual(closed);
	const jo = app.singers.create('Jo', 4, clock.now, room.id);
	expect(await gates(jar(jo.sessionToken)), 'a singer of tonight').toMatchObject({
		me: 200,
		tonight: 200,
		songs: true
	});
	const other = app.singers.create('Ana', 5, clock.now, app.rooms.create(clock.now).id);
	expect(await gates(jar(other.sessionToken)), 'another room’s session').toEqual(closed);
});

test('#4811: after the close, last night’s phones still online hold no name and no spot tonight', async () => {
	const { app, clock } = installApp();
	const maya = joined(app, 'Maya', 1);
	const theo = joined(app, 'Theo', 2);
	app.presence.connect(maya.id, T0);
	app.presence.connect(theo.id, T0);
	const capBefore = process.env.ENCORE_MAX_PHONES;
	process.env.ENCORE_MAX_PHONES = '2';
	try {
		expect(roomFull(app as never, app.activeRoomId).full, 'both of tonight’s phones fill the room').toBe(true);
		clock.now = T0 + 60_000;
		await ok(await end(event(maya.cookies, 'POST', ending)));
		clock.now += END_UNDO_MS + 1;
		settleNightEnd(app as never);
		expect(roomMembership(app as never, app.activeRoomId), 'nobody is in tonight’s room').toEqual({
			here: [],
			away: []
		});
		expect(roomFull(app as never, app.activeRoomId).full).toBe(false);
		// A new guest takes a name last night's phone still holds; Join again still finds that phone's old seat.
		const { singer } = doJoin(app as never, { displayName: 'Theo', slot: 3 });
		expect(singer.displayName).toBe('Theo');
		expect(roomMembership(app as never, app.activeRoomId, { lastNight: true }).here.map((s) => s.id)).toEqual([
			maya.id,
			theo.id
		]);
	} finally {
		if (capBefore === undefined) delete process.env.ENCORE_MAX_PHONES;
		else process.env.ENCORE_MAX_PHONES = capBefore;
	}
});
