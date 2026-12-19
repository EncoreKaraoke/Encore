// ENC-API-055 (D-17, DL-BLD-32): POST /api/room/night/show -> ApiOk<{ recap }>, "Show the night". The `night` room
// control (D-02): anyone joined unless the room's host locked it, only between songs. It replaced /api/host/tonight.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { existsSync } from 'node:fs';
import { at } from '$test';
import { migratedDb, seedCheerers, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { POST as showNight } from '$routes/api/room/night/show/+server';
import { signColourOf, type ApiOk, type RecapTotals, type ServerEvent } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

function installApp() {
	const db = seedRows(migratedDb(), { media: ['m1', 'm2'] });
	// The TV's holds (D-21): T-11 "So far" is the scene the next broadcast carries.
	const tv: unknown[] = [];
	const room: ServerEvent[] = [];
	const rooms = new RoomRepository(db);
	const app = {
		db,
		activeRoomId: rooms.create(T0).id,
		rooms,
		singers: new SingerRepository(db),
		state: new AuthoritativeState(),
		playLog: new PlayLog(db),
		nights: new NightLog(db),
		mediaById: new Map<string, unknown>([
			['m1', { id: 'm1', title: 'Fly Away', artist: 'Lenny Kravitz' }],
			['m2', { id: 'm2', title: 'Mayday' }]
		]),
		publish: (e: ServerEvent) => room.push(e),
		outbox: { ...quietOutbox(), tvHold: (h: unknown) => void tv.push(h) },
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, tv, room };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function jar(token?: string) {
	const values = new Map<string, string>(token ? [[SESSION_COOKIE, token]] : []);
	return {
		get: (name: string) => values.get(name),
		set: (name: string, value: string) => void values.set(name, value),
		delete: (name: string) => void values.delete(name)
	};
}
function event(cookies: ReturnType<typeof jar>) {
	const url = new URL('/api/room/night/show', ORIGIN);
	const request = new Request(url, { method: 'POST', headers: { host: '192.168.1.20:3000' } });
	return routeEvent({ request, url, route: { id: null }, getClientAddress: () => '192.168.1.50', cookies }) as never;
}
type App = ReturnType<typeof installApp>['app'];
function joined(app: App, name = 'Theo') {
	const s = app.singers.create(name, 3, T0, app.activeRoomId);
	return { id: s.id, cookies: jar(s.sessionToken) };
}
const fans = (n: number, prefix = 'fan-') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
/** A finished turn the room saw, seven people cheering. */
function sing(app: App, singerId: string, entryId: string, mediaId: string, at: number) {
	app.playLog.record(mediaId, entryId, at);
	app.nights.record(
		{
			roomId: app.activeRoomId,
			singerId,
			personId: null,
			mediaId,
			entryId,
			startedAt: at,
			endedAt: at + 180_000,
			end: 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: seedCheerers(app.db, fans(7), at, app.activeRoomId) }
	);
}

test('/api/host/tonight is gone, with no alias left behind', () => {
	expect(existsSync(at('src/routes/api/host/tonight'))).toBe(false);
	expect(existsSync(at('src/routes/api/room/night/show/+server.ts'))).toBe(true);
});

test('anyone joined shows the night: ApiOk with the recap, the TV holds T-11, the room broadcast nothing', async () => {
	const { app, tv, room } = installApp();
	const maya = app.singers.create('Maya', 1, T0, app.activeRoomId);
	sing(app, maya.id, 'e1', 'm1', T0 - 600_000);
	const res = await showNight(event(joined(app).cookies));
	expect(res.status).toBe(200);
	const body = (await res.json()) as ApiOk<{ recap: RecapTotals }>;
	expect(body.ok).toBe(true);
	expect(body.data.recap).toMatchObject({ songs: 1, singers: 1, cheers: 7, privateCount: 0 });
	expect(body.data.recap.loud).toMatchObject({
		turnId: 'e1',
		song: { id: 'm1', title: 'Fly Away', artist: 'Lenny Kravitz', signColour: signColourOf('m1') },
		singer: { singerId: maya.id }
	});
	expect(tv).toEqual([{ kind: 'so-far' }]);
	expect(room).toEqual([]);
});

test('an opted-out loudest singer is counted in the answer and never named in it', async () => {
	const { app, tv } = installApp();
	const maya = app.singers.create('Maya', 1, T0, app.activeRoomId);
	const ana = app.singers.create('Ana', 2, T0, app.activeRoomId);
	app.nights.setRecording([ana.id], false, T0);
	sing(app, maya.id, 'e1', 'm1', T0 - 900_000);
	// As recordTurn does for "Don't keep my nights": held for the recap, never written. Nine people cheered.
	app.playLog.record('m2', 'e2', T0 - 600_000);
	const turn = { roomId: app.activeRoomId, singerId: ana.id, personId: null, mediaId: 'm2', entryId: 'e2' };
	const counts = { keyChanges: 0, cheerers: seedCheerers(app.db, fans(9, 'f'), T0, app.activeRoomId) };
	const timing = { startedAt: T0 - 600_000, endedAt: T0 - 420_000, end: 'finished' as const };
	app.nights.holdUnkept({ ...turn, ...timing, keyShift: 0, guideLevel: null }, counts);

	const res = await showNight(event(joined(app).cookies));
	const { data } = (await res.json()) as ApiOk<{ recap: RecapTotals }>;
	expect(data.recap).toMatchObject({ songs: 2, singers: 2, cheers: 16, privateCount: 1 });
	expect(data.recap.loud?.singer.singerId).toBe(maya.id);
	const sent = JSON.stringify([data, tv]);
	for (const trace of [ana.id, 'Ana', 'Mayday']) expect(sent).not.toContain(trace);
});

test('never over a song or ahead of one waiting (409 stale, busy); nothing sung is 404 not_found', async () => {
	const { app, tv } = installApp();
	const { cookies } = joined(app);
	const empty = await showNight(event(cookies));
	expect(empty.status).toBe(404);
	expect(await empty.json()).toEqual({ ok: false, code: 'not_found', retryable: false, detail: { reason: 'empty' } });

	const maya = app.singers.create('Maya', 1, T0, app.activeRoomId);
	sing(app, maya.id, 'e1', 'm1', T0 - 600_000);
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'q1', mediaId: 'm2', singerId: maya.id, status: 'queued', rotationSeq: -1, addedAt: 1 }
	});
	const busy = await showNight(event(cookies));
	expect(busy.status).toBe(409);
	expect(await busy.json()).toEqual({ ok: false, code: 'stale', retryable: false, detail: { reason: 'busy' } });
	expect(tv).toEqual([]);
});

test('a stepped-out, held or failed turn is not in line, so it does not block (the phone row checks the same)', async () => {
	const { app, tv } = installApp();
	const maya = app.singers.create('Maya', 1, T0, app.activeRoomId);
	sing(app, maya.id, 'e1', 'm1', T0 - 600_000);
	const kept = { mediaId: 'm2', singerId: maya.id, rotationSeq: -1, addedAt: 1 };
	app.state.applyQueueOp({ op: 'line.add', entry: { ...kept, id: 'out', status: 'queued', outAt: T0 - 60_000 } });
	app.state.applyQueueOp({ op: 'line.add', entry: { ...kept, id: 'held', status: 'held' } });
	app.state.applyQueueOp({ op: 'line.add', entry: { ...kept, id: 'failed', status: 'failed' } });
	expect(app.state.entries.map((e) => e.id)).toEqual(['out', 'held', 'failed']);
	const res = await showNight(event(joined(app).cookies));
	expect(res.status).toBe(200);
	expect(tv).toEqual([{ kind: 'so-far' }]);
});

test('a phone not joined is 401 not_joined; with `night` locked a guest is 403 locked and the host is not', async () => {
	const { app, tv } = installApp();
	const roomId = app.activeRoomId;
	const maya = app.singers.create('Maya', 1, T0, roomId);
	sing(app, maya.id, 'e1', 'm1', T0 - 600_000);
	const stranger = await showNight(event(jar()));
	expect(stranger.status).toBe(401);
	expect(await stranger.json()).toMatchObject({ ok: false, code: 'not_joined' });

	const host = joined(app, 'Host');
	app.rooms.takeHost(roomId, host.id, T0);
	app.rooms.setHostLocks(roomId, ['night']);
	const guest = await showNight(event(joined(app).cookies));
	expect(guest.status).toBe(403);
	expect(await guest.json()).toEqual({ ok: false, code: 'locked', retryable: false, detail: { host: host.id } });
	expect(tv).toEqual([]);
	expect((await showNight(event(host.cookies))).status).toBe(200);
});
