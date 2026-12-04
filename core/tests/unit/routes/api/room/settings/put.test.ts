// D-43 (ENC-API-143): GET and PUT /api/room/settings over D-43's RoomSettings, behind canRoom('settings') and, for
// the phase times, canRoom('phases'). Driven through the real handlers against a real SettingsRepository.
import { test, expect, afterEach } from 'bun:test';
import { GET, PUT } from '$routes/api/room/settings/+server';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb } from '$lib/server/db/test-db';
import type { ServerEvent } from '$lib/contract';
import type { RoomSettings } from '$lib/contract/settings';
import type { HostState, RoomControl } from '$lib/contract/roles';

const APP_KEY = Symbol.for('encore.app');
const ROOM = 'active-room';

function installApp({ joined = true, locks = [] as RoomControl[] } = {}) {
	const settings = new SettingsRepository(migratedDb());
	const published: ServerEvent[] = [];
	const sound: string[] = [];
	const host = locks.length
		? ({ by: { singerId: 'h1' }, since: new Date(0).toISOString(), locks, all: false } as HostState)
		: null;
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		singers: { bySessionToken: () => (joined ? { id: 's1', roomId: ROOM } : null) },
		rooms: { host: () => host },
		now: () => 0,
		settings,
		activeRoomId: ROOM,
		publish: (e: ServerEvent) => published.push(e),
		checks: { soundUntested: () => sound.push('untested'), refresh: async () => [] }
	};
	return { settings, published, sound };
}

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const cookies = { get: () => 'token' };
function put(body: unknown) {
	const url = new URL('http://x/api/room/settings');
	const request = new Request(url, {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return PUT({ request, cookies, url } as never);
}
const data = async (res: Response) => ((await res.json()) as { data: RoomSettings }).data;
const fieldOf = async (res: Response) => ((await res.json()) as { detail?: { field?: string } }).detail?.field;

test('GET: a new room has D-43 defaults; joined only', async () => {
	installApp();
	const res = await GET({ cookies } as never);
	expect(res.status).toBe(200);
	expect(await data(res)).toMatchObject({
		queueOrder: 'fair',
		whoCanSkip: 'everyone',
		songsPerGuest: 3,
		presenceGraceMinutes: 5,
		audioOutput: 'tv',
		guideLevelDefault: 0.35,
		songIntro: 'short',
		phasePeakAt: 1320,
		phaseLateAt: 1470,
		autoStartSec: 5
	});
	installApp({ joined: false });
	const anon = await GET({ cookies } as never);
	expect(anon.status).toBe(401);
	expect(((await anon.json()) as { code: string }).code).toBe('not_joined');
});

test('PUT: each row saves on its own and answers the whole settings, with settings:changed for the room', async () => {
	const { settings, published } = installApp();
	expect(await data(await put({ patch: { songsPerGuest: null } }))).toMatchObject({ songsPerGuest: null });
	const res = await put({ patch: { songIntro: 'full' } });
	expect(res.status).toBe(200);
	expect(await data(res)).toMatchObject({ songsPerGuest: null, songIntro: 'full' });
	expect(settings.getRoom(ROOM)).toMatchObject({ songsPerGuest: null, songIntro: 'full' });
	expect(published.filter((e) => e.type === 'settings:changed')).toHaveLength(2);
});

test('PUT: an unknown key, a read-only key, the ceiling or an out-of-range value is bad_request, and writes nothing', async () => {
	const { settings } = installApp();
	const cases: [Record<string, unknown>, string][] = [
		[{ noSuchSetting: 1 }, 'noSuchSetting'],
		[{ queueOrder: 'fcfs' }, 'queueOrder'],
		[{ maxQualityRank: 1 }, 'maxQualityRank'],
		[{ songsPerGuest: 4 }, 'songsPerGuest'],
		[{ presenceGraceMinutes: 0 }, 'presenceGraceMinutes'],
		[{ presenceGraceMinutes: 241 }, 'presenceGraceMinutes'],
		[{ guideLevelDefault: 1.5 }, 'guideLevelDefault'],
		[{ audioOutput: 'hdmi' }, 'audioOutput'],
		[{ autoStartSec: 31 }, 'autoStartSec'],
		[{ phasePeakAt: 2880 }, 'phasePeakAt'],
		[{ whoCanSkip: 'nobody', songIntro: 'full' }, 'whoCanSkip']
	];
	for (const [patch, field] of cases) {
		const res = await put({ patch });
		expect(res.status, JSON.stringify(patch)).toBe(400);
		expect(await fieldOf(res), JSON.stringify(patch)).toBe(field);
	}
	expect(settings.getRoom(ROOM)).toMatchObject({ queueOrder: 'fair', songIntro: 'short', presenceGraceMinutes: 5 });
	for (const body of [{ tvChorus: true }, { patch: [] }, { patch: 'x' }]) expect((await put(body)).status).toBe(400);
});

test('PUT: phaseLateAt must be after phasePeakAt, checked against the stored time too', async () => {
	const { settings } = installApp();
	expect(await fieldOf(await put({ patch: { phaseLateAt: 1320 } }))).toBe('phaseLateAt');
	expect(await fieldOf(await put({ patch: { phasePeakAt: 1500 } }))).toBe('phasePeakAt');
	expect((await put({ patch: { phasePeakAt: 1260, phaseLateAt: 1500 } })).status).toBe(200);
	expect(settings.getRoom(ROOM)).toMatchObject({ phasePeakAt: 1260, phaseLateAt: 1500 });
});

test('PUT: not joined is 401; a lock on settings is 403 locked naming the host; phases need their own control', async () => {
	installApp({ joined: false });
	expect((await put({ patch: { songIntro: 'full' } })).status).toBe(401);

	installApp({ locks: ['settings'] });
	const locked = await put({ patch: { songIntro: 'full' } });
	expect(locked.status).toBe(403);
	expect(await locked.json()).toMatchObject({ code: 'locked', detail: { host: 'h1' } });
	// The phase times are C-07's, the `phases` control: open while only `settings` is locked.
	expect((await put({ patch: { phasePeakAt: 1260 } })).status).toBe(200);

	installApp({ locks: ['phases'] });
	expect((await put({ patch: { phaseLateAt: 1500 } })).status).toBe(403);
	expect((await put({ patch: { songIntro: 'full' } })).status).toBe(200);
	expect((await put({ patch: { songIntro: 'short', phaseLateAt: 1500 } })).status).toBe(403);
});

test('PUT: a new audio output sends the room back to the sound test; the same one does not', async () => {
	const { sound } = installApp();
	await put({ patch: { audioOutput: 'tv' } });
	expect(sound).toEqual([]);
	await put({ patch: { audioOutput: 'soundbar' } });
	expect(sound).toEqual(['untested']);
});

test('PUT: the old Settings pages still write their TV and lyrics fields (shim: legacy-adapter)', async () => {
	const { settings } = installApp();
	expect((await put({ patch: { tvChorus: true, lyricsLeadMs: 0 } })).status).toBe(200);
	expect(settings.getRoom(ROOM)).toMatchObject({ tvChorus: true, lyricsLeadMs: 0 });
});
