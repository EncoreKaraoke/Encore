// ENC-API-135 (D-35, G-37): POST /api/room/leave {} -> ApiOk<{}>. The session ends on the SERVER (proposal 20): the
// token stops resolving and the singer's sockets close. Queued turns go, a duet goes solo with its D-07 notice, the
// host is released with `notice.release` (D-02, D-40), a song on stage ends like End song (D-05), and the device
// cookie is left for Join again. Idempotent; `room_ended` after End the night closed the night.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { DEVICE_COOKIE, PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { serverHub } from '$lib/server/app';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { POST as leave } from '$routes/api/room/leave/+server';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type ServerEvent } from '$lib/contract';
import type { RoomNotice } from '$lib/contract/socket';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { routeEvent } from '../../../server/http/route-event';
import type { HubApp } from '$lib/server/app';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;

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

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	rooms.start(room.id, T0); // past H-03's Start the party: the hold is always on (CLN-001)
	const clock = { now: T0 };
	const published: ServerEvent[] = [];
	const notices: RoomNotice[] = [];
	const released: string[] = [];
	let refreshed = 0;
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
		publish: (e: ServerEvent) => void published.push(e),
		serverHub: (actor?: string) => serverHub(app as unknown as HubApp, actor),
		outbox: {
			...quietOutbox(),
			roomChanged: (...n: RoomNotice[]) => void notices.push(...n),
			releaseSinger: (id: string) => void released.push(id),
			refreshMembership: () => void refreshed++
		},
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room, clock, published, notices, released, refreshed: () => refreshed };
}
type App = ReturnType<typeof installApp>['app'];

function jar(values: Record<string, string> = {}) {
	const map = new Map(Object.entries(values));
	return {
		map,
		get: (n: string) => map.get(n),
		set: (n: string, v: string) => void map.set(n, v),
		delete: (n: string, _opts?: unknown) => void map.delete(n)
	};
}
type Jar = ReturnType<typeof jar>;

function post(cookies: Jar, body?: unknown, raw?: string) {
	const url = new URL('/api/room/leave', ORIGIN);
	const request = new Request(url, {
		method: 'POST',
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: raw ?? (body === undefined ? undefined : JSON.stringify(body))
	});
	return leave(routeEvent({ request, url, cookies, params: {}, route: { id: '/api/room/leave' } }) as never);
}

function joined(app: App, name: string, slot: 1 | 2 | 3 = 1) {
	const s = app.singers.create(name, slot, app.now(), app.activeRoomId);
	return { id: s.id, token: s.sessionToken, cookies: jar({ [SESSION_COOKIE]: s.sessionToken }) };
}

const turn = (id: string, singerId: string, mediaId: string, extra: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: -1,
	addedAt: Number(id.replace(/\D/g, '')) || 1,
	...extra
});

test('Leave answers ApiOk<{}>, ends the session on the server, closes its sockets and deletes encore_singer', async () => {
	const { app, published, released } = installApp();
	const maya = joined(app, 'Maya');
	const theo = joined(app, 'Theo', 2);
	maya.cookies.set(DEVICE_COOKIE, 'device-token');
	const res = await post(maya.cookies, {});
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ ok: true, data: {} });
	expect(app.singers.bySessionToken(maya.token), 'the old cookie still resolves to the guest who left').toBeNull();
	expect(released).toEqual([maya.id]);
	expect(maya.cookies.map.has(SESSION_COOKIE)).toBe(false);
	// The device cookie is not touched: Join again still knows a kept person.
	expect(maya.cookies.get(DEVICE_COOKIE)).toBe('device-token');
	expect(published).toContainEqual({ type: 'singer:left', singerId: maya.id });
	// Only theirs: another guest's session is untouched.
	expect(app.singers.bySessionToken(theo.token)?.id).toBe(theo.id);
});

test('#3891: on plain HTTP the clear is not Secure, as the join set it, so the browser applies it', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const cleared: unknown[] = [];
	const cookies = { ...maya.cookies, delete: (n: string, o: unknown) => void cleared.push([n, o]) };
	expect((await post(cookies, {})).status).toBe(200);
	expect((await post(cookies, {})).status).toBe(200);
	expect(cleared).toEqual([
		[SESSION_COOKIE, { path: '/', secure: false }],
		[SESSION_COOKIE, { path: '/', secure: false }]
	]);
});

test('#3891: behind an HTTPS public origin the clear is Secure, as the join set it', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const cleared: unknown[] = [];
	const cookies = { ...maya.cookies, delete: (n: string, o: unknown) => void cleared.push([n, o]) };
	process.env.ENCORE_PUBLIC_ORIGIN = 'https://karaoke.example';
	try {
		expect((await post(cookies, {})).status).toBe(200);
	} finally {
		delete process.env.ENCORE_PUBLIC_ORIGIN;
	}
	expect(cleared).toEqual([[SESSION_COOKIE, { path: '/', secure: true }]]);
});

test('an empty body is the same as {}, and leaving again with the same cookie is ApiOk<{}> (idempotent)', async () => {
	const { app, released } = installApp();
	const maya = joined(app, 'Maya');
	expect((await post(maya.cookies)).status).toBe(200);
	const again = await post(jar({ [SESSION_COOKIE]: maya.token }));
	expect(again.status).toBe(200);
	expect(await again.json()).toEqual({ ok: true, data: {} });
	expect(released).toEqual([maya.id]);
});

test('their queued turns are removed through the line (turn.remove), and others’ stay', async () => {
	const { app, published } = installApp();
	const maya = joined(app, 'Maya');
	const theo = joined(app, 'Theo', 2);
	app.state.hydrate([turn('e1', theo.id, 'm1'), turn('e2', maya.id, 'm2'), turn('e3', maya.id, 'm3')], null);
	await post(maya.cookies, {});
	expect(app.state.entries.map((e) => e.id)).toEqual(['e1']);
	// One line change per removed turn.
	expect(published.filter((e) => e.type === 'changed')).toHaveLength(2);
});

test('drops them from here: presence forgets them and the room re-derives who is in it', async () => {
	const { app, refreshed } = installApp();
	const maya = joined(app, 'Maya');
	app.presence.connect(maya.id, app.now());
	expect(app.presence.online()).toContain(maya.id);
	await post(maya.cookies, {});
	expect(app.presence.online()).not.toContain(maya.id);
	expect(refreshed()).toBeGreaterThan(0);
});

test('the host leaving clears the host and emits notice.release (D-02, D-40)', async () => {
	const { app, room, notices } = installApp();
	const hana = joined(app, 'Hana');
	app.rooms.takeHost(room.id, hana.id, T0);
	app.rooms.setHostLocks(room.id, ['skip']);
	await post(hana.cookies, {});
	expect(app.rooms.host(room.id)).toBeNull();
	expect(notices).toContainEqual(expect.objectContaining({ key: 'notice.release', by: { singerId: hana.id } }));
});

test('a duet they were partner to goes back to a solo turn, with its D-07 notice', async () => {
	const { app, notices } = installApp();
	const theo = joined(app, 'Theo');
	const ana = joined(app, 'Ana', 2);
	app.state.hydrate([turn('e1', theo.id, 'm1', { partnerId: ana.id, duet: { state: 'joined' } })], null);
	await post(ana.cookies, {});
	const solo = app.state.entries.find((e) => e.id === 'e1')!;
	expect(solo.singerId).toBe(theo.id);
	expect(solo.duet ?? null).toBeNull();
	expect(notices).toContainEqual(expect.objectContaining({ key: 'notice.duetSolo', turnId: 'e1' }));
});

test('leaving while your own song is on stage ends it like End song first, so the TV never holds you', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	const theo = joined(app, 'Theo', 2);
	app.state.hydrate([turn('e1', maya.id, 'm1'), turn('e2', theo.id, 'm2')], null);
	handlePlayerCommand({ cmd: 'play' }, serverHub(app as never));
	expect(app.state.playback.currentEntryId).toBe('e1');
	await post(maya.cookies, {});
	expect(app.state.playback.currentEntryId).toBe('e2');
	expect(app.state.entries.some((e) => e.id === 'e1')).toBe(false);
	// Written as a skip, like End song (D-05), once the handoff's frames are out.
	await new Promise((r) => setImmediate(r));
	expect(app.nights.recapTurns(app.activeRoomId, 0).map((t) => [t.entryId, t.end])).toEqual([['e1', 'skipped']]);
});

test('401 not_joined with no singer cookie; 400 bad_request for a body that is not {}', async () => {
	const { app } = installApp();
	const none = await post(jar(), {});
	expect(none.status).toBe(401);
	expect(await none.json()).toEqual({ ok: false, code: 'not_joined', retryable: false });
	const maya = joined(app, 'Maya');
	for (const res of [
		await post(maya.cookies, { opId: 'x' }),
		await post(maya.cookies, []),
		await post(maya.cookies, 'leave'),
		await post(maya.cookies, undefined, '{not json')
	]) {
		expect(res.status).toBe(400);
		expect(await res.json()).toMatchObject({ ok: false, code: 'bad_request' });
	}
	// Refused, so still in the room.
	expect(app.singers.bySessionToken(maya.token)?.id).toBe(maya.id);
});

test('410 room_ended after End the night closed the night this singer joined', async () => {
	const { app, room, clock } = installApp();
	const maya = joined(app, 'Maya');
	clock.now += 60_000;
	app.nights.close(room.id, clock.now);
	const res = await post(maya.cookies, {});
	expect(res.status).toBe(410);
	expect(await res.json()).toMatchObject({ ok: false, code: 'room_ended' });
	expect(app.singers.bySessionToken(maya.token)?.id).toBe(maya.id);
	// Someone who joined after the close is in the next night, and may leave it.
	clock.now += 1000;
	expect((await post(joined(app, 'Theo', 2).cookies, {})).status).toBe(200);
});

test('500 internal, retryable, when anything else fails', async () => {
	const { app } = installApp();
	const maya = joined(app, 'Maya');
	Object.assign(app, {
		nights: {
			closedAt: () => {
				throw new Error('disk');
			}
		}
	});
	const res = await post(maya.cookies, {});
	expect(res.status).toBe(500);
	expect(await res.json()).toEqual({ ok: false, code: 'internal', retryable: true });
});
