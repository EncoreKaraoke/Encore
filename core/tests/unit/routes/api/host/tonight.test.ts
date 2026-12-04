// POST /api/host/tonight: "Show the night". The `night` room control (D-02): anyone joined unless the room's host
// locked it, only between songs, to the TV alone.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayLog } from '$lib/server/media/play-log';
import { NightLog } from '$lib/server/nights/repository';
import { POST as showNight } from '$routes/api/host/tonight/+server';
import type { ServerEvent } from '$lib/contract';
import { legacySlotColor } from '$lib/ws/legacy-adapter';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

function installApp() {
	const db = migratedDb();
	const room: ServerEvent[] = [];
	const tv: ServerEvent[] = [];
	const rooms = new RoomRepository(db);
	const roomId = rooms.create(T0).id;
	const app = {
		db,
		activeRoomId: roomId,
		rooms,
		singers: new SingerRepository(db),
		state: new AuthoritativeState(),
		playLog: new PlayLog(db),
		nights: new NightLog(db),
		mediaById: new Map<string, unknown>([
			['m1', { title: 'Fly Away' }],
			['m2', { title: 'Mayday' }]
		]),
		publish: (e: ServerEvent) => room.push(e),
		publishTv: (e: ServerEvent) => tv.push(e),
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room, tv, roomId };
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
	const url = new URL('/api/host/tonight', ORIGIN);
	const request = new Request(url, { method: 'POST', headers: { host: '192.168.1.20:3000' } });
	return { request, url, route: { id: null }, getClientAddress: () => '192.168.1.50', cookies } as never;
}
/** A phone joined to the active room, as its cookie jar. */
function joined(app: ReturnType<typeof installApp>['app'], name = 'Theo') {
	const s = app.singers.create(name, 3, T0, app.activeRoomId);
	return { id: s.id, cookies: jar(s.sessionToken) };
}

/** A turn the room saw: its play, and its recorded row unless the singer opted out. */
function sing(
	app: ReturnType<typeof installApp>['app'],
	singerId: string,
	entryId: string,
	mediaId: string,
	at: number
) {
	app.playLog.record(mediaId, entryId, at);
	if (!app.nights.isRecording([singerId])) return;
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
		// Seven people cheered.
		{ keyChanges: 0, cheerers: new Map(Array.from({ length: 7 }, (_, i) => [`fan-${i}`, at])) }
	);
}

test('anyone joined shows the night: the recap goes to the TV only, never the room broadcast', async () => {
	const { app, room, tv } = installApp();
	const maya = app.singers.create('Maya', 1, T0, app.activeRoomId);
	sing(app, maya.id, 'e1', 'm1', T0 - 600_000);
	const theo = joined(app);
	const res = await showNight(event(theo.cookies));
	expect(res.status).toBe(200);
	expect(room).toEqual([]);
	expect(tv).toEqual([
		{
			type: 'tv:tonight',
			tonight: {
				songs: 1,
				singers: 1,
				cheers: 7,
				first: { title: 'Fly Away', singer: { name: 'Maya', color: legacySlotColor(1) } },
				last: undefined,
				everyone: [{ name: 'Maya', color: legacySlotColor(1) }]
			}
		}
	]);
});

test('with an opted-out singer in the night, the TV gets songs only and never their name or colour', async () => {
	const { app, tv } = installApp();
	const maya = app.singers.create('Maya', 1, T0, app.activeRoomId);
	const ana = app.singers.create('Ana', 2, T0, app.activeRoomId);
	app.nights.setRecording([ana.id], false, T0);
	sing(app, maya.id, 'e1', 'm1', T0 - 900_000);
	sing(app, ana.id, 'e2', 'm2', T0 - 600_000);
	expect((await showNight(event(joined(app).cookies))).status).toBe(200);
	const sent = JSON.stringify(tv);
	expect(sent).not.toContain('Ana');
	expect(sent).not.toContain(legacySlotColor(2));
	expect(sent).not.toContain('Mayday');
	const tonight = (tv[0] as Extract<ServerEvent, { type: 'tv:tonight' }>).tonight;
	expect(tonight.songs).toBe(2);
	expect(tonight.singers).toBeUndefined();
	expect(tonight.cheers).toBeUndefined();
});

test('never over a song or ahead of one waiting, and nothing to show is a 404', async () => {
	const { app, tv } = installApp();
	const { cookies } = joined(app);
	expect((await showNight(event(cookies))).status).toBe(404);
	const maya = app.singers.create('Maya', 1, T0, app.activeRoomId);
	sing(app, maya.id, 'e1', 'm1', T0 - 600_000);
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id: 'q1', mediaId: 'm2', singerId: maya.id, status: 'queued', rotationSeq: -1, addedAt: 1 }
	});
	const busy = await showNight(event(cookies));
	expect(busy.status).toBe(409);
	expect(((await busy.json()) as { reason: string }).reason).toBe('busy');
	expect(tv).toEqual([]);
});

test('a phone not joined is 401 not_joined; with `night` locked, a guest is 403 locked and the host is not', async () => {
	const { app, tv, roomId } = installApp();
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
