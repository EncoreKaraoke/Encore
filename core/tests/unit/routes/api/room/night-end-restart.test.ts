// #4085: End now pauses the song on stage (2 min left) and an Undo inside the minute plays it on. Whether End now
// paused it was only in process memory (night-end.ts `Pending.paused`), while the paused playback was on disk, so after
// a restart inside the Undo window the Undo answered 200 and the song stayed paused. It is `rooms.ended_paused` now.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb } from '$lib/server/db/test-db';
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
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { resumeNightEnd } from '$lib/server/nights/night-end';
import { DELETE as undo, POST as end } from '$routes/api/room/night/end/+server';
import { routeEvent } from '../../../server/http/route-event';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import type { Slot } from '$lib/contract/state';
import type { HubApp } from '$lib/server/app';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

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

function installApp(db = migratedDb(), clock = { now: T0 }) {
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	rooms.start(room.id, T0);
	const app = {
		db,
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
		publish: () => {},
		serverHub: (actor?: string) => serverHub(app as unknown as HubApp, actor),
		outbox: quietOutbox(),
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, clock };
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
function event(cookies: ReturnType<typeof jar>, method: string) {
	const url = new URL('/api/room/night/end', ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' }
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
function joined(app: App, name: string, slot: Slot) {
	const s = app.singers.create(name, slot, T0, app.activeRoomId);
	return { id: s.id, cookies: jar(s.sessionToken) };
}

test('control: without a restart, the Undo plays the paused song on', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya', 1);
	app.state.hydrate(
		[{ id: 'e-0', mediaId: 'm1', singerId: maya.id, status: 'queued', rotationSeq: 0, addedAt: 1 } as QueueEntry],
		null
	);
	handlePlayerCommand({ cmd: 'play' }, serverHub(app as never));
	app.state.setPosition(80);
	expect((await end(event(maya.cookies, 'POST'))).status).toBe(200);
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: false });
	expect((await undo(event(maya.cookies, 'DELETE'))).status).toBe(200);
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: true });
});

test('a restart inside the Undo window: the Undo still plays the paused song on', async () => {
	const { app, clock } = installApp();
	const maya = joined(app, 'Maya', 1);
	app.state.hydrate(
		[{ id: 'e-0', mediaId: 'm1', singerId: maya.id, status: 'queued', rotationSeq: 0, addedAt: 1 } as QueueEntry],
		null
	);
	handlePlayerCommand({ cmd: 'play' }, serverHub(app as never));
	app.state.setPosition(80);
	// End now with 2 min left: the song stops where it is (paused, not ended).
	expect((await end(event(maya.cookies, 'POST'))).status).toBe(200);
	expect(app.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: false });

	// A new process 20 s later over the same database, with the queue and the (paused) playback as persistence wrote them.
	clock.now = T0 + 20_000;
	const { app: after } = installApp(app.db, clock);
	after.state.hydrate(app.state.entries as QueueEntry[], { ...app.state.playback });
	resumeNightEnd(after as never, () => {});

	const res = await undo(event(maya.cookies, 'DELETE'));
	expect(res.status).toBe(200);
	// FAILS today: the end is undone, but the song End now paused stays paused.
	expect(after.state.playback).toMatchObject({ currentEntryId: 'e-0', isPlaying: true });
});
