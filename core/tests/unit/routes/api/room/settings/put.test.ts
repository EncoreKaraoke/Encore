// D-31 (ENC-API-076): PUT /api/room/settings { patch } → ApiOk<RoomSettings>, behind canRoom('settings'), driven
// through the real handler against a real SettingsRepository.
import { test, expect, afterEach } from 'bun:test';
import { PUT } from '$routes/api/room/settings/+server';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';
import { DEFAULT_ROOM_SETTINGS, type RoomSettings, type ServerEvent } from '$lib/contract';
import type { HostState } from '$lib/contract/roles';

const APP_KEY = Symbol.for('encore.app');
const ROOM = 'active-room';

function installApp({ joined = true, host = null as HostState | null } = {}) {
	const settings = new SettingsRepository(migratedDb());
	const published: ServerEvent[] = [];
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		singers: { bySessionToken: () => (joined ? { id: 's1', roomId: ROOM } : null) },
		rooms: { host: () => host },
		now: () => 0,
		settings,
		activeRoomId: ROOM,
		publish: (e: ServerEvent) => published.push(e),
		state: { reorder: () => null },
		mediaById: new Map()
	};
	return { settings, published };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function put(body: unknown) {
	const url = new URL('http://x/api/room/settings');
	const request = new Request(url, {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return PUT({ request, cookies: { get: () => 'token' }, url } as never);
}

test('a patch saves on the served room and answers ApiOk with the new settings', async () => {
	const { settings, published } = installApp();
	const res = await put({ patch: { whoCanSkip: 'singer', autoStartSec: 10 } });
	expect(res.status).toBe(200);
	const body = (await res.json()) as { ok: true; data: RoomSettings };
	expect(body.ok).toBe(true);
	expect(body.data.whoCanSkip).toBe('singer');
	expect(body.data.autoStartSec).toBe(10);
	expect(settings.getRoom(ROOM).whoCanSkip).toBe('singer');
	expect(published.map((e) => e.type)).toContain('settings:changed');
});

test('one field at a time: a patch leaves every other field as it was', async () => {
	const { settings } = installApp();
	await put({ patch: { tvChorus: true } });
	const res = await put({ patch: { lyricsLeadMs: 0 } });
	const { data } = (await res.json()) as { data: RoomSettings };
	expect(data.tvChorus).toBe(true);
	expect(settings.getRoom(ROOM).lyricsLeadMs).toBe(0);
});

test('maxQualityRank is refused bad_request, and nothing is written', async () => {
	const { settings } = installApp();
	const res = await put({ patch: { maxQualityRank: 1, tvChorus: true } });
	expect(res.status).toBe(400);
	expect(await res.json()).toEqual({
		ok: false,
		code: 'bad_request',
		retryable: false,
		detail: { field: 'maxQualityRank' }
	});
	expect(settings.getRoom(ROOM).tvChorus).toBe(false);
});

test('an unknown key, or a body with no patch object, is bad_request', async () => {
	installApp();
	const stray = await put({ patch: { noSuchSetting: 1 } });
	expect(stray.status).toBe(400);
	expect(((await stray.json()) as { detail: { field: string } }).detail.field).toBe('noSuchSetting');
	for (const body of [{ tvChorus: true }, { patch: [] }, { patch: 'x' }])
		expect((await put(body)).status, JSON.stringify(body)).toBe(400);
});

test('autoStartSec defaults to 5 (OD-08) and is held to 0–30', async () => {
	const { settings } = installApp();
	expect(DEFAULT_ROOM_SETTINGS.autoStartSec).toBe(5);
	expect(settings.getRoom(ROOM).autoStartSec).toBe(5);
	await put({ patch: { autoStartSec: 99 } });
	expect(settings.getRoom(ROOM).autoStartSec).toBe(30);
	await put({ patch: { autoStartSec: 0 } });
	expect(settings.getRoom(ROOM).autoStartSec).toBe(0);
});

test('the queue order a new room starts on is fair (OD-07)', () => {
	expect(DEFAULT_ROOM_SETTINGS.queueOrder).toBe('fair');
});

test('not joined is 401 not_joined; a host lock on settings is 403 locked', async () => {
	installApp({ joined: false });
	const anon = await put({ patch: { tvChorus: true } });
	expect(anon.status).toBe(401);
	expect(((await anon.json()) as { code: string }).code).toBe('not_joined');

	const host = {
		by: { singerId: 'h1', name: 'Alex', slot: 1 },
		since: new Date(0).toISOString(),
		locks: ['settings'],
		all: false
	} as HostState;
	installApp({ host });
	const locked = await put({ patch: { tvChorus: true } });
	expect(locked.status).toBe(403);
	expect(await locked.json()).toMatchObject({ code: 'locked', detail: { host: 'h1' } });
});
