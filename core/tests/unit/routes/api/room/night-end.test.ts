// ENC-API-066 (D-23), as D-39 reshapes it: POST /api/room/night/end -> ApiOk<EndNightNow> and DELETE, its Undo within 1 min. The `night`
// room control (D-02). After the window the night closes, the code expires (D-19) and the line clears; a song on
// stage with under 30 s left finishes, any other stops.
import { test, expect, afterEach, spyOn } from 'bun:test';
import { nights } from '$lib/server/db/schema';
import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { at, joinBody } from '$test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { serverHub } from '$lib/server/app';
import { createSigner } from '$lib/server/signed-token';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { createPhases, PROMPT_MS } from '$lib/server/realtime/phases';
import { Crates } from '$lib/server/crates/repository';
import { removePerson, restorePerson } from '$lib/server/singers/remove';
import { handlePlayerCommand, handleTelemetry } from '$lib/server/realtime/player';
import { diffSnapshots } from '$lib/server/realtime/room-diff';
import { countsAsSung } from '$lib/server/nights/recap';
import {
	END_UNDO_MS,
	endNight,
	endedView,
	phaseClockRuns,
	resumeNightEnd,
	settleNightEnd,
	undoEnd
} from '$lib/server/nights/night-end';
import { DELETE as undo, POST as end } from '$routes/api/room/night/end/+server';
import { routeEvent } from '../../../server/http/route-event';
import { POST as joinRoom } from '$routes/api/join/+server';
import { EMPTY_SONG_PROFILE, type ApiError, type ApiOk, type Media, type QueueEntry } from '$lib/contract';
import type { RoomSnapshot, Slot, TvLastSong } from '$lib/contract/state';
import type { HubApp } from '$lib/server/app';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const iso = (ms: number) => new Date(ms).toISOString();

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const media = (id: string, durationSec: number): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

function installApp(db = migratedDb()) {
	seedRows(db, { media: ['m1', 'm2'] });
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	// The party has started (H-03): the hold before Start is always on (CLN-001), and these tests are past it.
	rooms.start(room.id, T0);
	const clock = { now: T0 };
	let changes = 0;
	const app = {
		db,
		checks: { phoneJoined: async () => {} },
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		settings: new SettingsRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-admin'),
		state: new AuthoritativeState(),
		playLog: new PlayLog(db),
		nights: new NightLog(db),
		plays: { onNowPlaying: () => {} },
		mediaById: new Map([
			['m1', media('m1', 200)],
			['m2', media('m2', 200)]
		]),
		signer: createSigner(undefined, () => clock.now),
		publish: () => {},
		serverHub: (actor?: string) => serverHub(app as unknown as HubApp, actor),
		outbox: { ...quietOutbox(), roomChanged: () => void changes++ },
		// T-02's last song (#5354), set by the hub's turn end.
		lastSong: undefined as TvLastSong | null | undefined,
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
function event(cookies: ReturnType<typeof jar>, method: string, path = '/api/room/night/end', body?: unknown) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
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

/** Maya on stage at `positionSec` of a 200 s song, Theo waiting. */
function onStage(app: App, positionSec: number) {
	const maya = joined(app, 'Maya', 1);
	const theo = joined(app, 'Theo', 2);
	app.state.hydrate(
		[maya, theo].map((s, i): QueueEntry => ({
			id: `e-${i}`,
			mediaId: `m${i + 1}`,
			singerId: s.id,
			status: 'queued',
			rotationSeq: i,
			addedAt: i + 1
		})),
		null
	);
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	app.state.setPosition(positionSec);
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: true });
	return { maya, theo };
}
const waiting = (app: App) => app.state.entries.filter((e) => e.status === 'queued').map((e) => e.id);
async function ok<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	return ((await res.json()) as ApiOk<T>).data;
}

test('POST ends the night: ApiOk<EndNightNow> a minute on, rooms.ended_at and its by set, the room told once', async () => {
	const { app, room, changes } = installApp();
	const ana = joined(app, 'Ana');
	const data = await ok<unknown>(await end(event(ana.cookies, 'POST')));
	const by = { singerId: ana.id };
	expect(data).toEqual({ when: 'now', at: iso(T0), undoUntil: iso(T0 + END_UNDO_MS), by });
	expect(app.rooms.endedAt(room.id)).toBe(T0);
	expect(app.rooms.endedBy(room.id)).toEqual(by);
	expect(endedView(app as never)).toEqual({ at: iso(T0), undoUntil: iso(T0 + END_UNDO_MS), by });
	expect(changes()).toBe(1);
});

test('a second POST while the Undo is open is 410 room_ended (the first won) and moves nothing', async () => {
	const { app, room, clock } = installApp();
	const ana = joined(app, 'Ana');
	await ok(await end(event(ana.cookies, 'POST')));
	clock.now += 10_000;
	const res = await end(event(joined(app, 'Theo', 2).cookies, 'POST'));
	expect(res.status).toBe(410);
	expect(await res.json()).toMatchObject({ ok: false, code: 'room_ended' });
	expect(app.rooms.endedAt(room.id)).toBe(T0);
	expect(endedView(app as never)?.by).toEqual({ singerId: ana.id });
});

test('night locked: POST 403 locked naming the host, DELETE of the host’s end 403 forbidden; not joined 401', async () => {
	const { app, room } = installApp();
	const host = joined(app, 'Hana');
	app.rooms.takeHost(room.id, host.id, T0);
	app.rooms.setHostLocks(room.id, ['night']);
	const guest = joined(app, 'Gus', 2);
	const post = await end(event(guest.cookies, 'POST'));
	expect(post.status).toBe(403);
	expect((await post.json()) as ApiError).toMatchObject({ ok: false, code: 'locked', detail: { host: host.id } });
	// Nothing to undo yet reads as that, whoever asks.
	const none = await undo(event(guest.cookies, 'DELETE'));
	expect([none.status, ((await none.json()) as ApiError).code]).toEqual([410, 'undo_expired']);
	// No session is 401 before any work, a bad body included (#5036).
	for (const method of ['POST', 'DELETE'])
		for (const body of [undefined, { when: 'never' }])
			expect((await (method === 'POST' ? end : undo)(event(jar(), method, undefined, body))).status).toBe(401);
	expect(app.rooms.endedAt(room.id)).toBeNull();
	await ok(await end(event(host.cookies, 'POST')));
	// The host's end: the guest, who didn't end it and is locked out of `night`, may not take it back.
	const del = await undo(event(guest.cookies, 'DELETE'));
	expect([del.status, ((await del.json()) as ApiError).code]).toEqual([403, 'forbidden']);
	await ok(await undo(event(host.cookies, 'DELETE')));
});

test('Undo within 1 min restores the line and the code: the same code still joins', async () => {
	const { app, room, clock } = installApp();
	onStage(app, 80);
	const ana = joined(app, 'Ana', 3);
	await ok(await end(event(ana.cookies, 'POST')));
	// Two minutes left: the song stops where it was, and Theo waits.
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: false });

	clock.now += END_UNDO_MS - 1;
	expect(await ok(await undo(event(ana.cookies, 'DELETE')))).toEqual({});
	expect(app.rooms.endedAt(room.id)).toBeNull();
	expect(endedView(app as never)).toBeNull();
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: true });
	expect(waiting(app)).toEqual(['e-1']);
	expect(app.rooms.byId(room.id)!.code).toBe(room.code);
	expect((await joinRoom(event(jar(), 'POST', '/api/join', joinBody(room.code, { name: 'Jo', slot: 4 })))).status).toBe(
		200
	);

	// Nothing closes later: the undone end's timer finds nothing to do.
	clock.now += 5 * END_UNDO_MS;
	settleNightEnd(app as never);
	expect(app.rooms.byId(room.id)!.code).toBe(room.code);
	expect(waiting(app)).toEqual(['e-1']);
});

test('after the window, joining with the old code returns code_expired; the line is cleared and the night closed', async () => {
	const { app, room, clock } = installApp();
	const { maya } = onStage(app, 80);
	// A song sung earlier tonight, so the night has a row to close.
	app.nights.record(
		{
			roomId: room.id,
			singerId: maya.id,
			personId: null,
			mediaId: 'm2',
			entryId: 'earlier',
			startedAt: T0 - 600_000,
			endedAt: T0 - 400_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map() }
	);
	const night = app.nights.currentNight(room.id, T0)!;
	const timers: { ms: number; run: () => void }[] = [];
	const ended = endNight(app as never, { singerId: maya.id }, 'now', (ms, run) => void timers.push({ ms, run }));
	expect(ended).toMatchObject({ ok: true, when: 'now', undoUntil: iso(T0 + END_UNDO_MS) });
	expect(timers.map((t) => t.ms)).toEqual([END_UNDO_MS + 1]);

	const left = joined(app, 'Left', 5);
	app.presence.connect(maya.id, T0);
	app.presence.connect(left.id, T0);
	app.presence.disconnect(left.id, T0 + 1);
	clock.now = T0 + END_UNDO_MS + 1;
	timers[0]!.run();
	expect(app.rooms.endedAt(room.id)).toBeNull();
	// A phone that left tonight is forgotten at the close, so the next party's roster and duet check never name it.
	expect(app.presence.known()).toEqual([maya.id]);
	expect(app.rooms.byId(room.id)!.code).not.toBe(room.code);
	const res = await joinRoom(event(jar(), 'POST', '/api/join', joinBody(room.code, { name: 'Jo', slot: 4 })));
	expect(res.status).toBe(410);
	expect(((await res.json()) as ApiError).code).toBe('code_expired');
	// Every waiting turn removed, the stopped song done, and a turn from now on starts the next night.
	expect(app.state.entries.filter((e) => e.status !== 'done')).toEqual([]);
	expect(app.state.playback.currentEntryId).toBeNull();
	expect(app.nights.currentNight(room.id, clock.now)).toBeNull();
	expect(app.nights.nightOf(room.id, clock.now)).not.toBe(night);

	// An Undo after the window is 410 undo_expired.
	const late = await undo(event(joined(app, 'Ana', 3).cookies, 'DELETE'));
	expect(late.status).toBe(410);
	expect(((await late.json()) as ApiError).code).toBe('undo_expired');
});

test('#4602 the close moves the stage on even when it is idle, so no line Undo minted before it outlives it', () => {
	const { app, clock } = installApp();
	const maya = joined(app, 'Maya', 1);
	const timers: { run: () => void }[] = [];
	endNight(app as never, { singerId: maya.id }, 'now', (_ms, run) => void timers.push({ run }));
	expect(app.state.playback.currentEntryId).toBeNull();
	const before = app.state.stageTurns;
	clock.now = T0 + END_UNDO_MS + 1;
	timers[0]!.run();
	expect(app.state.stageTurns).toBe(before + 1);
});

test('#4875 the close lets every screen taken out tonight back in, and the Undo window alone does not', () => {
	const { app, clock } = installApp();
	let restored = 0;
	Object.assign(app, { screens: { restoreAll: () => void restored++ } });
	const maya = joined(app, 'Maya', 1);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	expect(restored).toBe(0);
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	expect(restored).toBe(1);
});

test('#4876 the close starts the next night fresh: warm-up, auto, Last call off, and last night’s prompt gone', () => {
	const { app, clock } = installApp();
	const room = app.activeRoomId;
	const phases = createPhases({
		now: () => clock.now,
		localMinutes: () => (clock.now < T0 + END_UNDO_MS ? 60 : 20 * 60),
		stage: () => ({ on: false, endsAt: clock.now }),
		host: () => ({ singerId: 'h' }),
		load: () => app.rooms.phase(room),
		save: (patch) => app.rooms.setPhase(room, patch)
	});
	Object.assign(app, { phases });
	app.rooms.setPhase(room, { phase: 'peak', lastCall: true });
	phases.tick(); // the clock asks to go late
	expect(phases.view().pending?.to).toBe('late');
	const maya = joined(app, 'Maya', 1);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	expect(phases.view()).toMatchObject({
		phase: 'warmup',
		mode: 'auto',
		lastCall: false,
		pending: null,
		heldUntil: null
	});
	clock.now += PROMPT_MS;
	phases.tick();
	expect(app.rooms.phase(room).phase).not.toBe('late');
});

test('#5087 End now drops the clock’s prompt and holds the clock through the window; an Undo lets it ask again', () => {
	const { app, clock } = installApp();
	const room = app.activeRoomId;
	const phases = createPhases({
		now: () => clock.now,
		localMinutes: () => 23 * 60,
		stage: () => ({ on: false, endsAt: clock.now }),
		started: () => phaseClockRuns(app as never),
		host: () => ({ singerId: 'h' }),
		load: () => app.rooms.phase(room),
		save: (patch) => app.rooms.setPhase(room, patch)
	});
	Object.assign(app, { phases });
	expect(phases.tick().prompt?.to).toBe('peak');
	const maya = joined(app, 'Maya', 1);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	expect(phases.view().pending).toBeNull();
	// Inside the window the clock asks nothing and switches nothing.
	clock.now += 30_000;
	expect(phases.tick()).toEqual({ changed: false });
	expect(app.rooms.phase(room).phase).toBe('warmup');
	expect(undoEnd(app as never)).toBe(true);
	expect(phases.tick().prompt?.to).toBe('peak');
});

test('#4944 a night closed at 01:00 stays in warm-up until the next Start the party, though the clock reads late', () => {
	const { app, clock } = installApp();
	const room = app.activeRoomId;
	// No host, so auto would switch at once: as after the close, which releases the host.
	const phases = createPhases({
		now: () => clock.now,
		localMinutes: () => 60,
		stage: () => ({ on: false, endsAt: clock.now }),
		started: () => app.rooms.startedAt(room) !== null,
		host: () => null,
		load: () => app.rooms.phase(room),
		save: (patch) => app.rooms.setPhase(room, patch)
	});
	Object.assign(app, { phases });
	app.rooms.start(room, T0);
	app.rooms.setPhase(room, { phase: 'late' });
	const maya = joined(app, 'Maya', 1);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	clock.now += 10_000;
	phases.tick();
	expect(app.rooms.phase(room).phase).toBe('warmup');
	// The next party started at 01:00 is late, as the clock says.
	app.rooms.start(room, clock.now);
	phases.tick();
	expect(app.rooms.phase(room).phase).toBe('late');
});

test('#4892 the close features warm-up’s linked crate, replacing the one the late phase featured', () => {
	const { app, clock } = installApp();
	const room = app.activeRoomId;
	const phases = createPhases({
		now: () => clock.now,
		localMinutes: () => 20 * 60,
		stage: () => ({ on: false, endsAt: clock.now }),
		host: () => null,
		load: () => app.rooms.phase(room),
		save: (patch) => app.rooms.setPhase(room, patch)
	});
	const crates = new Crates(app.db);
	const workerHub = { canMake: () => true, canFetch: () => true };
	Object.assign(app, { phases, crates, workerHub, pendingDeletes: new Set<string>() });
	app.mediaById.set('m3', media('m3', 200));
	seedRows(app.db, { media: ['m3'], participants: ['h'], room });
	const doors = crates.create(room, 'Doors', 'warmup', 'h', T0);
	const closers = crates.create(room, 'Closers', 'late', 'h', T0);
	for (const c of [doors, closers]) for (const m of ['m1', 'm2', 'm3']) crates.addItem(c.id, m, T0);
	app.rooms.setPhase(room, { phase: 'late' });
	app.rooms.setFeatured(room, closers.id, null, T0);
	const maya = joined(app, 'Maya', 1);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	expect(app.rooms.featured(room)).toEqual({ crateId: doors.id, by: null });
});

test('#4880, #6231: a crate or a shelf featured by hand ends with the night', () => {
	const { app, clock } = installApp();
	const room = app.activeRoomId;
	const phases = createPhases({
		now: () => clock.now,
		localMinutes: () => 20 * 60,
		stage: () => ({ on: false, endsAt: clock.now }),
		host: () => null,
		load: () => app.rooms.phase(room),
		save: (patch) => app.rooms.setPhase(room, patch)
	});
	const crates = new Crates(app.db);
	Object.assign(app, { phases, crates });
	seedRows(app.db, { participants: ['h'], room });
	const belters = crates.create(room, 'Belters', null, 'h', T0);
	app.rooms.setFeatured(room, belters.id, 'h', T0);
	app.rooms.setFeaturedShelf(room, 'room-loves');
	const maya = joined(app, 'Maya', 1);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	expect(app.rooms.featured(room)).toEqual({ crateId: belters.id, by: 'h' });
	expect(app.rooms.featuredShelf(room)).toBe('room-loves');
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	expect(app.rooms.featured(room)).toEqual({ crateId: null, by: null });
	expect(app.rooms.featuredShelf(room)).toBeNull();
});

test('#4876 a room left on manual is back on auto for the next night', () => {
	const { app, clock } = installApp();
	const room = app.activeRoomId;
	const phases = createPhases({
		now: () => clock.now,
		localMinutes: () => 20 * 60,
		stage: () => ({ on: false, endsAt: clock.now }),
		host: () => null,
		load: () => app.rooms.phase(room),
		save: (patch) => app.rooms.setPhase(room, patch)
	});
	Object.assign(app, { phases });
	phases.pick('late', { singerId: 'h' });
	expect(app.rooms.phase(room)).toMatchObject({ phase: 'late', mode: 'manual' });
	const maya = joined(app, 'Maya', 1);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	expect(app.rooms.phase(room)).toMatchObject({ phase: 'warmup', mode: 'auto', since: T0 + END_UNDO_MS });
});

test('#4850 the close releases last night’s host and their locks: the next party has no host', () => {
	const { app, clock } = installApp();
	const hana = joined(app, 'Hana', 1);
	app.rooms.takeHost(app.activeRoomId, hana.id, T0);
	expect(app.rooms.host(app.activeRoomId)?.by.singerId).toBe(hana.id);
	endNight(app as never, { singerId: hana.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	expect(app.rooms.host(app.activeRoomId)).toBeNull();
});

test('#4850 a removal’s Undo ends with the night: after the close it is refused', () => {
	const { app, clock } = installApp();
	const ana = joined(app, 'Ana', 1);
	const ben = joined(app, 'Ben', 2);
	app.presence.connect(ana.id, T0);
	app.presence.connect(ben.id, T0);
	endNight(app as never, { singerId: ana.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS - 1_000;
	const removed = removePerson(app as never, app.activeRoomId, { singerId: ana.id }, ben.id);
	if (!('undo' in removed)) throw new Error(`refused ${removed.refused}`);
	clock.now = T0 + END_UNDO_MS;
	settleNightEnd(app as never);
	const gus = joined(app, 'Gus', 3);
	expect(restorePerson(app as never, { singerId: gus.id }, removed.undo, ben.id)).toBe('expired');
});

test('DELETE after the window is 410 undo_expired even with no timer fired: the read closes the night', async () => {
	const { app, room, clock } = installApp();
	onStage(app, 80);
	const ana = joined(app, 'Ana', 3);
	endNight(app as never, { singerId: ana.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS;
	expect(endedView(app as never)).toBeNull();
	const res = await undo(event(ana.cookies, 'DELETE'));
	expect(res.status).toBe(410);
	expect((await res.json()) as ApiError).toMatchObject({ ok: false, code: 'undo_expired' });
	expect(app.rooms.byId(room.id)!.code).not.toBe(room.code);
	expect(waiting(app)).toEqual([]);
});

test('the < 30 s rule: a song with 20 s left finishes and nothing starts after it; an Undo starts the next', async () => {
	const { app } = installApp();
	const { maya } = onStage(app, 180);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: true });
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback).toMatchObject({ currentEntryId: null, isPlaying: false });
	expect(waiting(app)).toEqual(['e-1']);
	// Play on an idle stage starts nothing either.
	handlePlayerCommand({ cmd: 'play' }, hub(app));
	expect(app.state.playback.currentEntryId).toBeNull();

	await ok(await undo(event(maya.cookies, 'DELETE')));
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-1', isPlaying: true });
});

test('the < 30 s rule: a song with 2 min left stops at once', () => {
	const { app } = installApp();
	const { maya } = onStage(app, 80);
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: false, positionSec: 80 });
	// An old phone's play or restart starts nothing while the night is ending: sent as the song's own singer, whom the
	// transport would otherwise obey, so only the guard stops it.
	handlePlayerCommand({ cmd: 'play' }, serverHub(app as never, maya.id));
	handlePlayerCommand({ cmd: 'restart', entryId: 'e-0' }, serverHub(app as never, maya.id));
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: false, positionSec: 80 });
});

test('a song held after a failure stays held while the night is ending: the TV’s resume starts nothing', () => {
	const { app } = installApp();
	const { maya } = onStage(app, 10);
	// Maya's song fails: Theo's is next, held under the TV's Skipped notice until the TV says resume.
	handleTelemetry({ entryId: 'e-0', positionSec: 10, failed: true }, hub(app));
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-1', isPlaying: false });
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	handleTelemetry({ entryId: 'e-1', positionSec: 0, resume: true }, hub(app));
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-1', isPlaying: false });
});

test('a restart mid-window keeps the end: its timer is armed for what is left, and it closes then', () => {
	const { app, room, clock } = installApp();
	const ana = joined(app, 'Ana');
	endNight(app as never, { singerId: ana.id }, 'now', () => {});
	clock.now = T0 + 20_000;
	// A new process over the same database: only the row remembers the end.
	const { app: after } = installApp(app.db);
	(after as { now: () => number }).now = () => clock.now;
	const timers: { ms: number; run: () => void }[] = [];
	resumeNightEnd(after as never, (ms, run) => void timers.push({ ms, run }));
	expect(endedView(after as never)?.undoUntil).toBe(iso(T0 + END_UNDO_MS));
	expect(timers.map((t) => t.ms)).toEqual([END_UNDO_MS - 20_000 + 1]);
	clock.now = T0 + END_UNDO_MS + 1;
	timers[0]!.run();
	expect(after.rooms.endedAt(room.id)).toBeNull();
	expect(after.rooms.byId(room.id)!.code).not.toBe(room.code);
});

test('#3825 a crash part-way through the close keeps the end, so the next boot runs the close again', () => {
	const { app, room, clock } = installApp();
	const ana = joined(app, 'Ana');
	endNight(app as never, { singerId: ana.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS + 1;
	app.nights.close = () => {
		throw new Error('crash');
	};
	expect(() => settleNightEnd(app as never)).toThrow('crash');
	expect(app.rooms.endedAt(room.id)).toBe(T0);

	const { app: after } = installApp(app.db);
	(after as { now: () => number }).now = () => clock.now;
	const flushed = spyOn(after.state, 'flushNow');
	resumeNightEnd(after as never, () => {});
	expect(after.rooms.endedAt(room.id)).toBeNull();
	expect(after.rooms.byId(room.id)!.code).not.toBe(room.code);
	expect(after.rooms.startedAt(room.id)).toBeNull();
	// The waiting turns' removal is on disk with the close, not 250 ms later.
	expect(flushed).toHaveBeenCalled();
});

test('#3825 a crash after the night was closed: the boot finishes the close without a second night', () => {
	const { app, room, clock } = installApp();
	const ana = joined(app, 'Ana');
	endNight(app as never, { singerId: ana.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS + 1;
	app.rooms.releaseHost = () => {
		throw new Error('crash');
	};
	expect(() => settleNightEnd(app as never)).toThrow('crash');
	// Still `ending` on disk: the open night is the marker the boot closes again.
	expect(app.rooms.endedAt(room.id)).toBe(T0);
	const rows = () => app.db.select().from(nights).all().length;
	const closed = rows();

	const { app: after } = installApp(app.db);
	(after as { now: () => number }).now = () => clock.now;
	resumeNightEnd(after as never, () => {});
	expect(rows()).toBe(closed);
	expect(after.rooms.endedAt(room.id)).toBeNull();
	expect(after.rooms.byId(room.id)!.code).not.toBe(room.code);
});

const written = () => new Promise<void>((resolve) => setImmediate(resolve));

test('#5357: a song cut by End now is never sung, and ended at End now: the close counts what the finale did', async () => {
	const { app, room, clock } = installApp();
	const { maya } = onStage(app, 10);
	app.playLog.record('m1', 'e-0', T0);
	clock.now = T0 + 10_000;
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: false });
	clock.now = T0 + 10_000 + END_UNDO_MS + 1;
	settleNightEnd(app as never);
	await written();
	const [turn] = app.nights.recapTurns(room.id, 0);
	expect(turn).toMatchObject({ entryId: 'e-0', end: 'cut', startedAt: T0, endedAt: T0 + 10_000 });
	expect(countsAsSung(turn!)).toBe(false);
});

test('#5354: the turn that leaves the stage is T-02`s last song, "Nice one" only when sung to its end; the close clears it', async () => {
	const { app, clock } = installApp();
	const { maya, theo } = onStage(app, 190);
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	expect(app.lastSong).toEqual({
		turnId: 'e-0',
		songId: 'm1',
		singer: { singerId: maya.id },
		skipped: false,
		endedAt: iso(T0)
	});
	// Theo's song is skipped: still the last song, with no "Nice one".
	expect(app.state.playback.currentEntryId).toBe('e-1');
	expect(handlePlayerCommand({ cmd: 'skip', entryId: 'e-1' }, serverHub(app as never, theo.id))).toBeNull();
	expect(app.lastSong).toMatchObject({ turnId: 'e-1', singer: { singerId: theo.id }, skipped: true });
	endNight(app as never, { singerId: maya.id }, 'now', () => {});
	clock.now = T0 + END_UNDO_MS + 1;
	settleNightEnd(app as never);
	await written();
	expect(app.lastSong).toBeNull();
});

test('#5391 review: a song that could not play is never the last song; the one sung before it stays', () => {
	const { app } = installApp();
	const { maya } = onStage(app, 190);
	handleTelemetry({ entryId: 'e-0', positionSec: 200, ended: true }, hub(app));
	expect(app.state.playback.currentEntryId).toBe('e-1');
	handleTelemetry({ entryId: 'e-1', positionSec: 0, failed: true }, hub(app));
	expect(app.lastSong).toMatchObject({ turnId: 'e-0', singer: { singerId: maya.id }, skipped: false });
});

test('room.ended goes out at once with at, undoUntil and by; its clearing is room.patch { ended: null }', () => {
	const snapshot = JSON.parse(readFileSync(joinPath(at('tests/fixtures/party'), 'duet.json'), 'utf8'))
		.snapshot as RoomSnapshot;
	const prev: RoomSnapshot = { ...snapshot, room: { ...snapshot.room, ended: null } };
	const ended = { at: iso(T0), undoUntil: iso(T0 + END_UNDO_MS), by: { singerId: 's-ana' } };
	const next: RoomSnapshot = { ...prev, room: { ...prev.room, ended } };
	expect(diffSnapshots(prev, next)).toEqual([{ type: 'room.ended', ...ended }]);
	expect(diffSnapshots(next, prev)).toEqual([{ type: 'room.patch', patch: { ended: null } }]);
});
