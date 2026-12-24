// ENC-API-055 (D-17): POST /api/room/night/show, "Show the night". #6052: the TV's T-11 "So far" card is gone, so the
// route answers 204 and does nothing, for the phone's control until the wide issue drops it. It keeps the `night` room
// control's gate (D-02): anyone joined unless the room's host locked it. It replaced /api/host/tonight.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { existsSync } from 'node:fs';
import { at } from '$test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { NightLog } from '$lib/server/nights/repository';
import { POST as showNight } from '$routes/api/room/night/show/+server';
import type { ServerEvent } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

function installApp() {
	const db = seedRows(migratedDb(), { media: ['m1'] });
	const room: ServerEvent[] = [];
	let changed = 0;
	const rooms = new RoomRepository(db);
	const app = {
		db,
		activeRoomId: rooms.create(T0).id,
		rooms,
		singers: new SingerRepository(db),
		state: new AuthoritativeState(),
		nights: new NightLog(db),
		publish: (e: ServerEvent) => room.push(e),
		outbox: { ...quietOutbox(), roomChanged: () => void changed++ },
		now: () => T0
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room, changed: () => changed };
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

test('/api/host/tonight is gone, with no alias left behind', () => {
	expect(existsSync(at('src/routes/api/host/tonight'))).toBe(false);
	expect(existsSync(at('src/routes/api/room/night/show/+server.ts'))).toBe(true);
});

test('anyone joined gets 204 with no body, and the room hears nothing', async () => {
	const { app, room, changed } = installApp();
	const res = await showNight(event(joined(app).cookies));
	expect(res.status).toBe(204);
	expect(await res.text()).toBe('');
	expect(room).toEqual([]);
	expect(changed()).toBe(0);
});

test('a phone not joined is 401 not_joined; with `night` locked a guest is 403 locked and the host is not', async () => {
	const { app } = installApp();
	const roomId = app.activeRoomId;
	const stranger = await showNight(event(jar()));
	expect(stranger.status).toBe(401);
	expect(await stranger.json()).toMatchObject({ ok: false, code: 'not_joined' });

	const host = joined(app, 'Host');
	app.rooms.takeHost(roomId, host.id, T0);
	app.rooms.setHostLocks(roomId, ['night']);
	const guest = await showNight(event(joined(app).cookies));
	expect(guest.status).toBe(403);
	expect(await guest.json()).toEqual({ ok: false, code: 'locked', retryable: false, detail: { host: host.id } });
	expect((await showNight(event(host.cookies))).status).toBe(204);
});
