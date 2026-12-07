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

// D-44 (ENC-API-144): the TV look, four groups over today's columns and five new ones.
test('GET: a room that never opened C-04 to C-06 reads the whole TV look at D-44’s defaults', async () => {
	installApp();
	const s = await data(await GET({ cookies } as never));
	expect(s.tvLyrics).toEqual({ style: 'fill', size: 'bigger', font: 'sign', caps: 'as', lines: '2', nudge: 0 });
	expect(s.tvBehind).toBe('beat');
	expect(s.tvDimLate).toBe(true);
	expect(s.tvOnScreen).toEqual({ progress: true, next: 'end', cheers: true, qr: 'between', code: true });
});

test('PUT: a group merges shallowly, writing each field to its column', async () => {
	const { settings } = installApp();
	const s = await data(await put({ patch: { tvLyrics: { size: 'huge' } } }));
	expect(s.tvLyrics).toEqual({ style: 'fill', size: 'huge', font: 'sign', caps: 'as', lines: '2', nudge: 0 });
	await put({ patch: { tvLyrics: { style: 'bounce', font: 'plain', caps: 'caps', lines: '2', nudge: -0.3 } } });
	expect(settings.getRoom(ROOM)).toMatchObject({
		lyricsHighlight: 'off',
		lyricsBall: 'bounce',
		lyricsScalePct: 125,
		lyricsFont: 'system',
		lyricsCase: 'upper',
		lyricsLinesBefore: 1,
		lyricsLinesAfter: 2,
		lyricsLeadMs: 340
	});
	await put({ patch: { tvLyrics: { style: 'line', size: 'big', lines: '0', nudge: 1 } } });
	expect(settings.getRoom(ROOM)).toMatchObject({
		lyricsHighlight: 'line',
		lyricsBall: 'off',
		lyricsScalePct: 80,
		lyricsLinesBefore: 0,
		lyricsLinesAfter: 0,
		lyricsLeadMs: -960
	});
	const back = await data(await GET({ cookies } as never));
	expect(back.tvLyrics).toEqual({ style: 'line', size: 'big', font: 'plain', caps: 'caps', lines: '0', nudge: 1 });
});

test('PUT: tvBehind, tvDimLate and tvOnScreen round-trip through their columns', async () => {
	const { settings, published } = installApp();
	const s = await data(
		await put({
			patch: {
				tvBehind: 'viz',
				tvDimLate: false,
				tvOnScreen: { progress: false, next: 'always', cheers: false, qr: 'off', code: false }
			}
		})
	);
	expect(s).toMatchObject({
		tvBehind: 'viz',
		tvDimLate: false,
		tvOnScreen: { progress: false, next: 'always', cheers: false, qr: 'off', code: false }
	});
	expect(settings.getRoom(ROOM)).toMatchObject({
		tvBehind: 'viz',
		tvDimLate: false,
		tvProgressStyle: 'off',
		tvNextMode: 'always',
		tvReactions: false,
		tvQrMode: 'off',
		tvCodeShown: false
	});
	expect(await data(await put({ patch: { tvOnScreen: { qr: 'always' } } }))).toMatchObject({
		tvOnScreen: { progress: false, next: 'always', cheers: false, qr: 'always', code: false }
	});
	// One settings:changed a write, which the room's broadcast turns into `room.patch { settings }`.
	expect(published.filter((e) => e.type === 'settings:changed')).toHaveLength(2);
});

test('PUT: inside a group an unknown key is ignored, and a wrong type or an off-grid nudge is bad_request', async () => {
	const { settings } = installApp();
	expect((await put({ patch: { tvLyrics: { size: 'big', sparkle: true } } })).status).toBe(200);
	expect(settings.getRoom(ROOM).lyricsScalePct).toBe(80);
	const before = settings.getRoom(ROOM);
	for (const [patch, field] of [
		[{ tvLyrics: { size: 'giant' } }, 'tvLyrics.size'],
		[{ tvLyrics: { nudge: 1.5 } }, 'tvLyrics.nudge'],
		[{ tvLyrics: { nudge: 0.25 } }, 'tvLyrics.nudge'],
		[{ tvLyrics: { lines: 2 } }, 'tvLyrics.lines'],
		[{ tvLyrics: 'huge' }, 'tvLyrics'],
		[{ tvOnScreen: { cheers: 'yes' } }, 'tvOnScreen.cheers'],
		[{ tvOnScreen: [] }, 'tvOnScreen'],
		[{ tvBehind: 'black' }, 'tvBehind'],
		[{ tvDimLate: 1 }, 'tvDimLate'],
		[{ tvNextMode: 'off' }, 'tvNextMode']
	] as const) {
		const res = await put({ patch });
		expect(res.status, JSON.stringify(patch)).toBe(400);
		expect(await fieldOf(res), JSON.stringify(patch)).toBe(field);
	}
	expect(settings.getRoom(ROOM)).toEqual(before);
});

test('PUT: the TV look is the settings control: 401 not joined, 403 locked naming the host', async () => {
	installApp({ joined: false });
	expect((await put({ patch: { tvBehind: 'one' } })).status).toBe(401);
	installApp({ locks: ['settings'] });
	const res = await put({ patch: { tvLyrics: { size: 'big' } } });
	expect(res.status).toBe(403);
	expect(await res.json()).toMatchObject({ code: 'locked', detail: { host: 'h1' } });
});

test('PUT: two phones on the same field, last write wins', async () => {
	installApp();
	await put({ patch: { tvOnScreen: { next: 'off' } } });
	expect((await data(await put({ patch: { tvOnScreen: { next: 'end' } } }))).tvOnScreen.next).toBe('end');
});

test('PUT: the columns with no row yet are still written by name (shim: legacy-adapter, #3542)', async () => {
	const { settings } = installApp();
	// upForGrabs re-sends the room's sync, which this fake app has no state for; `up-for-grabs` drives it on a real box.
	const patch = {
		songIntroEnabled: false,
		songIntroMs: 4000,
		tvReactions: false,
		tvChorus: true,
		loudnessNormalization: false,
		lyricsRomanization: true,
		lyricsTranslation: true
	};
	expect((await put({ patch })).status).toBe(200);
	expect(settings.getRoom(ROOM)).toMatchObject(patch);
});

test('PUT: a TV look column by its stored name is bad_request; its wire field writes it (CLN-001)', async () => {
	const { settings } = installApp();
	const before = settings.getRoom(ROOM);
	for (const key of ['lyricsLeadMs', 'lyricsHighlight', 'lyricsBall', 'lyricsFont', 'tvProgressStyle']) {
		const res = await put({ patch: { [key]: before[key as keyof typeof before] } });
		expect(res.status, key).toBe(400);
		expect(await fieldOf(res), key).toBe(key);
	}
	expect(settings.getRoom(ROOM)).toEqual(before);
});

test('PUT: the reading switches and the Now singing card are wire rows (#3542); a bad value is bad_request', async () => {
	const { settings } = installApp();
	const s = await data(await put({ patch: { lyricsRomanization: true, lyricsTranslation: true, handoffMs: 5000 } }));
	expect(s).toMatchObject({ lyricsRomanization: true, lyricsTranslation: true, handoffMs: 5000, upForGrabs: true });
	expect(settings.getRoom(ROOM)).toMatchObject({ songIntroEnabled: true, songIntroMs: 5000 });
	expect((await data(await put({ patch: { handoffMs: 0 } }))).handoffMs).toBe(0);
	expect(settings.getRoom(ROOM)).toMatchObject({ songIntroEnabled: false, songIntroMs: 5000 });
	for (const [patch, field] of [
		[{ handoffMs: 400 }, 'handoffMs'],
		[{ handoffMs: 10_001 }, 'handoffMs'],
		[{ handoffMs: 2500.5 }, 'handoffMs'],
		[{ lyricsTranslation: 'yes' }, 'lyricsTranslation'],
		[{ upForGrabs: 1 }, 'upForGrabs']
	] as const) {
		const res = await put({ patch });
		expect(res.status, JSON.stringify(patch)).toBe(400);
		expect(await fieldOf(res), JSON.stringify(patch)).toBe(field);
	}
});

test('PUT: one phone gets 60 writes at once, then 429 rate_limited with Retry-After, one back a second; others are not held', async () => {
	const { settings } = installApp();
	const app = (globalThis as Record<PropertyKey, unknown>)[APP_KEY] as {
		now: () => number;
		singers: { bySessionToken: () => { id: string; roomId: string } };
	};
	let clock = 0;
	let me = 's1';
	app.now = () => clock;
	app.singers.bySessionToken = () => ({ id: me, roomId: ROOM });
	for (let i = 0; i < 60; i++) expect((await put({ patch: { tvDimLate: i % 2 === 0 } })).status).toBe(200);
	const held = await put({ patch: { tvDimLate: true } });
	expect(held.status).toBe(429);
	expect(await held.json()).toEqual({ ok: false, code: 'rate_limited', retryable: true });
	expect(held.headers.get('retry-after')).toBe('1');
	// Nothing was written by the refused one.
	expect(settings.getRoom(ROOM).tvDimLate).toBe(false);
	// Another phone has its own bucket; this one gets a write back a second later.
	me = 's2';
	expect((await put({ patch: { tvDimLate: true } })).status).toBe(200);
	me = 's1';
	clock = 1_000;
	expect((await put({ patch: { tvDimLate: false } })).status).toBe(200);
	expect((await put({ patch: { tvDimLate: false } })).status).toBe(429);
});
