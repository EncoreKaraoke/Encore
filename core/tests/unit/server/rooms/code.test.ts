// ENC-API-057 (D-19, OD-15): a join code rotates on the admin's ask and after 12 h with nobody here. Phones already in
// stay in, and an old code is told it expired, never what replaced it.
import { test, expect, afterEach } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { POST as join } from '$routes/api/join/+server';
import { GET as me } from '$routes/api/me/+server';
import { GET as preview } from '$routes/api/join/[code]/+server';
import { POST as rotate } from '$routes/api/admin/rooms/[roomId]/code/+server';
import { RoomRepository, CODE_IDLE_MS, PREVIOUS_CODE_MS } from '$lib/server/rooms/repository';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { HostKey, ADMIN_COOKIE } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { rotateRoomCode, sweepRoomCode } from '$lib/server/rooms/code';
import { migratedDb } from '$lib/server/db/test-db';
import { buildTvSnapshot, previousCodeOf, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { diffTv } from '$lib/server/tv/tv-diff';
import type { ApiError, ApiOk, RoomSnapshot, ServerEvent } from '$lib/contract';
import { at, joinBody } from '$test';
import { readFileSync } from 'node:fs';
import { routeEvent } from '../http/route-event';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;
const ORIGIN = 'http://192.168.1.20:3000';

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function installApp() {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	const clock = { now: T0 };
	const published: ServerEvent[] = [];
	const rebroadcasts: number[] = [];
	const remoteJoins: number[] = [];
	const app = {
		db,
		checks: { phoneJoined: async () => void remoteJoins.push(clock.now) },
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		presence: new PresenceTracker(),
		nights: { closedAt: () => null },
		settings: new SettingsRepository(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-admin'),
		state: { entries: [] as unknown[] },
		publish: (e: ServerEvent) => void published.push(e),
		// The room broadcast that carries a new code to the TVs.
		outbox: { ...quietOutbox(), roomChanged: () => void rebroadcasts.push(clock.now) },
		now: () => clock.now
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return { app, room, clock, rebroadcasts, remoteJoins, admin: jar({ [ADMIN_COOKIE]: app.hostKey.open(T0) }) };
}

function jar(initial: Record<string, string> = {}) {
	const values = new Map(Object.entries(initial));
	return {
		get: (n: string) => values.get(n),
		set: (n: string, v: string) => void values.set(n, v),
		delete: (n: string) => void values.delete(n)
	};
}

function event(cookies: ReturnType<typeof jar>, path: string, body?: unknown, params: Record<string, string> = {}) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method: body === undefined ? 'GET' : 'POST',
		headers: { host: '192.168.1.20:3000', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({
		request,
		url,
		cookies,
		params,
		route: { id: path },
		getClientAddress: () => '192.168.1.50'
	}) as never;
}

test('joining with an old code returns 410 code_expired and no detail, never the new code', async () => {
	const { app, room } = installApp();
	const fresh = rotateRoomCode(app as never, room.id)!;
	expect(fresh.code).not.toBe(room.code);

	const res = await join(event(jar(), '/api/join', joinBody(room.code, { name: 'Jo' })));
	expect(res.status).toBe(410);
	const body = (await res.json()) as ApiError;
	expect(body).toMatchObject({ ok: false, code: 'code_expired', retryable: false });
	expect(body.detail).toBeUndefined();
	expect(JSON.stringify(body)).not.toContain(fresh.code);

	const peek = await preview(event(jar(), `/api/join/${room.code}`, undefined, { code: room.code }));
	expect(peek.status).toBe(410);
	expect(JSON.stringify(await peek.json())).not.toContain(fresh.code);

	// A code nobody ever used is still a plain 404, and the new code joins.
	expect((await join(event(jar(), '/api/join', joinBody('ZZZZ99', { name: 'Jo' })))).status).toBe(404);
	expect((await join(event(jar(), '/api/join', joinBody(fresh.code, { name: 'Jo' })))).status).toBe(200);
});

test('#5273: a phone joining from another machine tells the checks; the box’s own browser does not', async () => {
	const { room, remoteJoins } = installApp();
	const local = { ...(event(jar(), '/api/join', joinBody(room.code, { name: 'Ruth' })) as object) };
	expect((await join({ ...local, getClientAddress: () => '127.0.0.1' } as never)).status).toBe(200);
	expect(remoteJoins).toHaveLength(0);
	expect((await join(event(jar(), '/api/join', joinBody(room.code, { name: 'Sam' })))).status).toBe(200);
	expect(remoteJoins).toHaveLength(1);
});

test('phones in the room keep their session after rotation', async () => {
	const { app, room, rebroadcasts } = installApp();
	const phone = jar();
	await join(event(phone, '/api/join', joinBody(room.code, { name: 'Sam' })));
	const before = ((await (await me(event(phone, '/api/me'))).json()) as { singer: { id: string } }).singer.id;
	rotateRoomCode(app as never, room.id);
	expect(phone.get(SESSION_COOKIE)).toBeDefined();
	const after = await me(event(phone, '/api/me'));
	expect(after.status).toBe(200);
	expect(((await after.json()) as { singer: { id: string } }).singer.id).toBe(before);
	// One room broadcast takes the new code to the TVs.
	expect(rebroadcasts).toHaveLength(1);
});

test('the admin rotates the code; the old one is kept as previousCode for 10 min; guests and unknown rooms are refused', async () => {
	const { room, clock, admin } = installApp();
	clock.now = T0 + 5_000;
	const res = await rotate(event(admin, `/api/admin/rooms/${room.id}/code`, {}, { roomId: room.id }));
	expect(res.status).toBe(200);
	const { data } = (await res.json()) as ApiOk<{ code: string; previousCode: string; previousCodeUntil: string }>;
	expect(data.previousCode).toBe(room.code);
	expect(data.code).not.toBe(room.code);
	expect(Date.parse(data.previousCodeUntil)).toBe(clock.now + PREVIOUS_CODE_MS);

	expect((await rotate(event(jar(), `/api/admin/rooms/${room.id}/code`, {}, { roomId: room.id }))).status).toBe(401);
	expect((await rotate(event(admin, '/api/admin/rooms/nope/code', {}, { roomId: 'nope' }))).status).toBe(404);
});

test('the code expires after 12 h with nobody here, and anyone here keeps it (OD-15)', () => {
	const { app, room, clock, rebroadcasts } = installApp();
	const codeOf = () => app.rooms.byId(room.id)!.code;
	expect(app.rooms.codeState(room.id).codeExpiresAt).toBe(T0 + CODE_IDLE_MS);

	clock.now = T0 + 11 * 3_600_000;
	sweepRoomCode(app as never, room.id, true);
	expect(app.rooms.codeState(room.id).codeExpiresAt).toBe(clock.now + CODE_IDLE_MS);

	clock.now += CODE_IDLE_MS - 1;
	sweepRoomCode(app as never, room.id, false);
	expect(codeOf()).toBe(room.code);

	clock.now += 1;
	sweepRoomCode(app as never, room.id, false);
	expect(codeOf()).not.toBe(room.code);
	expect(app.rooms.codeState(room.id).previousCode).toBe(room.code);
	expect(rebroadcasts).toEqual([clock.now]);
});

// #2325 (D-19, T-01): the TV's half of a rotation, through the real repository and the TV snapshot and its deltas.
const tvRoom = (code: string): RoomSnapshot => {
	const r = JSON.parse(readFileSync(at('tests/fixtures/party/theo.json'), 'utf8')).snapshot as RoomSnapshot;
	return { ...r, room: { ...r.room, code } };
};
const tvFacts = (now: number, previousCode?: string): TvFacts => ({
	now,
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: ORIGIN,
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: '' }),
	...(previousCode && { previousCode })
});
const tvAt = (app: ReturnType<typeof installApp>['app'], roomId: string, now: number) => {
	const code = app.rooms.byId(roomId)!.code;
	return buildTvSnapshot(tvRoom(code), tvFacts(now, previousCodeOf(app.rooms.codeState(roomId), now)));
};

test('after a rotation the TV snapshot carries the old code for 10 minutes, then drops it', () => {
	const { app, room, clock } = installApp();
	expect(tvAt(app, room.id, clock.now).room.previousCode).toBeUndefined();

	clock.now = T0 + 5_000;
	const fresh = rotateRoomCode(app as never, room.id)!;
	const rotated = clock.now;
	const during = tvAt(app, room.id, rotated);
	expect(during.room.code).toBe(fresh.code);
	expect(during.room.previousCode).toBe(room.code);
	// The QR carries the new code only.
	expect(during.room.joinUrl).toBe(`${ORIGIN}/join/${fresh.code}`);
	expect(during.room.joinUrl).not.toContain(room.code);

	expect(tvAt(app, room.id, rotated + PREVIOUS_CODE_MS - 1).room.previousCode).toBe(room.code);
	expect(tvAt(app, room.id, rotated + PREVIOUS_CODE_MS).room.previousCode).toBeUndefined();
});

test('the rotation reaches a TV as one room patch with the new code, the QR and the struck old one; the drop as another', () => {
	const { app, room, clock } = installApp();
	const before = tvAt(app, room.id, clock.now);
	rotateRoomCode(app as never, room.id);
	const during = tvAt(app, room.id, clock.now);
	const rotate = diffTv(before, during).find((d) => d.type === 'tv.patch');
	expect(rotate).toMatchObject({ patch: { room: { code: during.room.code, previousCode: room.code } } });
	expect((rotate as { patch: TvSnapshotPatch }).patch.room!.qrSvg).not.toBe(before.room.qrSvg);

	// `room` goes whole, so the patch that drops the old code carries no `previousCode` key at all.
	const after = tvAt(app, room.id, clock.now + PREVIOUS_CODE_MS);
	const drop = diffTv(during, after).find((d) => d.type === 'tv.patch') as { patch: TvSnapshotPatch } | undefined;
	expect(drop?.patch.room).toBeDefined();
	expect('previousCode' in drop!.patch.room!).toBe(false);
	// Nothing moves inside the window.
	expect(diffTv(during, tvAt(app, room.id, clock.now + 60_000))).toEqual([]);
});

test('no old code, or none with a deadline, is nothing to show', () => {
	expect(previousCodeOf({ previousCode: null, previousCodeUntil: T0 + 1 }, T0)).toBeUndefined();
	expect(previousCodeOf({ previousCode: 'OLD999', previousCodeUntil: null }, T0)).toBeUndefined();
});

type TvSnapshotPatch = Partial<ReturnType<typeof buildTvSnapshot>>;
