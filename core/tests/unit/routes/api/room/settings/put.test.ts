// D-43 (ENC-API-143): GET and PUT /api/room/settings over D-43's RoomSettings, behind canRoom('settings') and, for
// the phase times, canRoom('phases'). Driven through the real handlers against a real SettingsRepository.
import { test, expect, afterEach } from 'bun:test';
import { GET as getRoute, PUT } from '$routes/api/room/settings/+server';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import type { ServerEvent } from '$lib/contract';
import type { RoomSettings } from '$lib/contract/settings';
import type { ListShelves } from '$lib/contract/lists';
import type { HostState, RoomControl } from '$lib/contract/roles';
import { hooked, routeEvent } from '../../../../server/http/route-event';

const GET = hooked(getRoute);

const APP_KEY = Symbol.for('encore.app');
const ROOM = 'active-room';

function installApp({ joined = true, locks = [] as RoomControl[] } = {}) {
	const settings = new SettingsRepository(seedRows(migratedDb(), { rooms: [ROOM] }));
	const published: ServerEvent[] = [];
	const sound: string[] = [];
	const grabs: (boolean | undefined)[] = [];
	const host = locks.length
		? ({ by: { singerId: 'h1' }, since: new Date(0).toISOString(), locks, all: false } as HostState)
		: null;
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		singers: { bySessionToken: () => (joined ? { id: 's1', roomId: ROOM } : null) },
		rooms: { host: () => host },
		now: () => 0,
		settings,
		activeRoomId: ROOM,
		nights: { closedAt: () => null },
		publish: (e: ServerEvent) => published.push(e),
		checks: { soundUntested: () => sound.push('untested'), rebuild: async () => (sound.push('rebuilt'), true) },
		upForGrabs: (emptied?: boolean) => void grabs.push(emptied)
	};
	return { settings, published, sound, grabs };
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
	return PUT(routeEvent({ request, cookies, url }) as never);
}
const data = async (res: Response) => ((await res.json()) as { data: RoomSettings }).data;
const fieldOf = async (res: Response) => ((await res.json()) as { detail?: { field?: string } }).detail?.field;

test('GET: a new room has D-43 defaults; joined only', async () => {
	installApp();
	const res = await GET({ cookies } as never);
	expect(res.status).toBe(200);
	const body = await data(res);
	expect(body).toMatchObject({
		queueOrder: 'fair',
		whoCanSkip: 'everyone',
		// AT-SET-01 (ENC-NGSET-001): Songs in queue is 10, under a box cap of 10.
		songsPerGuest: 10,
		processCap: 10,
		presenceGraceMinutes: 5,
		audioOutput: 'tv',
		guideLevelDefault: 0.35,
		phasePeakAt: 1320,
		phaseLateAt: 1470,
		autoStartSec: 5
	});
	// No Song intro on the wire: nothing plays it (#3564).
	expect(body).not.toHaveProperty('songIntro');
	installApp({ joined: false });
	const anon = await GET({ cookies } as never);
	expect(anon.status).toBe(401);
	expect(((await anon.json()) as { code: string }).code).toBe('not_joined');
});

test('PUT: each row saves on its own and answers the whole settings, with settings:changed for the room', async () => {
	const { settings, published } = installApp();
	// No limit needs an uncapped box (NG-071 (5)).
	settings.setGlobal({ maxProcessesPerSinger: 0 });
	expect(await data(await put({ patch: { songsPerGuest: null } }))).toMatchObject({ songsPerGuest: null });
	const res = await put({ patch: { whoCanSkip: 'singer' } });
	expect(res.status).toBe(200);
	expect(await data(res)).toMatchObject({ songsPerGuest: null, whoCanSkip: 'singer' });
	expect(settings.getRoom(ROOM)).toMatchObject({ songsPerGuest: null, whoCanSkip: 'singer' });
	expect(published.filter((e) => e.type === 'settings:changed')).toHaveLength(2);
});

test('PUT: an unknown key, a read-only key, the ceiling or an out-of-range value is bad_request, and writes nothing', async () => {
	const { settings } = installApp();
	const cases: [Record<string, unknown>, string][] = [
		[{ noSuchSetting: 1 }, 'noSuchSetting'],
		[{ queueOrder: 'fcfs' }, 'queueOrder'],
		[{ maxQualityRank: 1 }, 'maxQualityRank'],
		// NG-073: 1 to 20 or null.
		[{ songsPerGuest: 0 }, 'songsPerGuest'],
		[{ songsPerGuest: 21 }, 'songsPerGuest'],
		[{ songsPerGuest: 2.5 }, 'songsPerGuest'],
		[{ songsPerGuest: '5' }, 'songsPerGuest'],
		// Read-only: the box's Processing at once.
		[{ processCap: 0 }, 'processCap'],
		[{ presenceGraceMinutes: 0 }, 'presenceGraceMinutes'],
		[{ presenceGraceMinutes: 241 }, 'presenceGraceMinutes'],
		[{ guideLevelDefault: 1.5 }, 'guideLevelDefault'],
		[{ audioOutput: 'hdmi' }, 'audioOutput'],
		[{ autoStartSec: 31 }, 'autoStartSec'],
		[{ phasePeakAt: 2880 }, 'phasePeakAt'],
		// #5816: Song intro is gone from the settings, so it is an unknown key now.
		[{ songIntro: 'full' }, 'songIntro'],
		[{ whoCanSkip: 'nobody', tvDimLate: false }, 'whoCanSkip']
	];
	for (const [patch, field] of cases) {
		const res = await put({ patch });
		expect(res.status, JSON.stringify(patch)).toBe(400);
		expect(await fieldOf(res), JSON.stringify(patch)).toBe(field);
	}
	expect(settings.getRoom(ROOM)).toMatchObject({
		queueOrder: 'fair',
		tvDimLate: true,
		presenceGraceMinutes: 5
	});
	// An empty patch names no control to check and changes nothing (#5036).
	for (const body of [{ tvReactions: true }, { patch: [] }, { patch: 'x' }, { patch: {} }])
		expect((await put(body)).status).toBe(400);
});

test('AT-SET-02 (ENC-NGSET-001): Songs in queue takes every whole number from 1 to 20 under an uncapped box', async () => {
	const { settings } = installApp();
	settings.setGlobal({ maxProcessesPerSinger: 0 });
	for (let n = 1; n <= 20; n++)
		expect(await data(await put({ patch: { songsPerGuest: n } }))).toMatchObject({ songsPerGuest: n });
	expect(settings.getRoom(ROOM).songsPerGuest).toBe(20);
});

test('AT-SET-04, AT-SET-05: Songs in queue over Processing at once, or No limit under a cap, is 409; uncapped takes both', async () => {
	const { settings, published } = installApp();
	settings.setGlobal({ maxProcessesPerSinger: 12 });
	expect(await data(await put({ patch: { songsPerGuest: 12 } }))).toMatchObject({ songsPerGuest: 12, processCap: 12 });
	for (const songsPerGuest of [15, 13, null]) {
		const res = await put({ patch: { songsPerGuest } });
		expect(res.status, String(songsPerGuest)).toBe(409);
		expect(await res.json()).toMatchObject({ code: 'below_queue_limit', detail: { cap: '12' } });
	}
	expect(settings.getRoom(ROOM).songsPerGuest).toBe(12);
	expect(published.filter((e) => e.type === 'settings:changed')).toHaveLength(1);
	// AT-SET-05: with Processing at once No limit, Songs in queue may be 20 or No limit too.
	settings.setGlobal({ maxProcessesPerSinger: 0 });
	for (const songsPerGuest of [20, null]) expect((await put({ patch: { songsPerGuest } })).status).toBe(200);
	expect(await data(await GET({ cookies } as never))).toMatchObject({ songsPerGuest: null, processCap: 0 });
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
	expect((await put({ patch: { whoCanSkip: 'singer' } })).status).toBe(401);

	installApp({ locks: ['settings'] });
	const locked = await put({ patch: { whoCanSkip: 'singer' } });
	expect(locked.status).toBe(403);
	expect(await locked.json()).toMatchObject({ code: 'locked', detail: { host: 'h1' } });
	// The phase times are C-07's, the `phases` control: open while only `settings` is locked.
	expect((await put({ patch: { phasePeakAt: 1260 } })).status).toBe(200);

	installApp({ locks: ['phases'] });
	expect((await put({ patch: { phaseLateAt: 1500 } })).status).toBe(403);
	expect((await put({ patch: { whoCanSkip: 'singer' } })).status).toBe(200);
	expect((await put({ patch: { whoCanSkip: 'everyone', phaseLateAt: 1500 } })).status).toBe(403);
});

test('PUT: a new audio output sends the room back to the sound test; the same one does not', async () => {
	const { sound, published } = installApp();
	await put({ patch: { audioOutput: 'tv' } });
	expect(sound).toEqual([]);
	await put({ patch: { audioOutput: 'soundbar' } });
	expect(sound).toEqual(['untested', 'rebuilt']);
	// #5460: the reset check rides the settings broadcast, rather than a checks push of its own.
	expect(published.map((e) => e.type)).toEqual(['settings:changed', 'settings:changed']);
});

test('PUT: Up for grabs picks the lobby afresh and is told in the one settings broadcast (#5460)', async () => {
	const { published, grabs } = installApp();
	expect((await put({ patch: { upForGrabs: true } })).status).toBe(200);
	expect(grabs).toEqual([true]);
	expect(published.map((e) => e.type)).toEqual(['settings:changed']);
	expect((await put({ patch: { lyricsTranslation: true } })).status).toBe(200);
	expect(grabs).toEqual([true]);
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

test('PUT: a stored column with no wire field of its name is bad_request, so nothing writes by name (#3542)', async () => {
	const { settings } = installApp();
	const before = settings.getRoom(ROOM);
	for (const key of ['lyricsLeadMs', 'lyricsHighlight', 'lyricsBall', 'lyricsFont', 'tvProgressStyle', 'tvReactions']) {
		const res = await put({ patch: { [key]: before[key as keyof typeof before] } });
		expect(res.status, key).toBe(400);
		expect(await fieldOf(res), key).toBe(key);
	}
	expect(settings.getRoom(ROOM)).toEqual(before);
});

test('PUT: the reading switches are wire rows (#3542); a bad value, or the gone Now singing card (#5260), is bad_request', async () => {
	installApp();
	const s = await data(await put({ patch: { lyricsRomanization: true, lyricsTranslation: true } }));
	expect(s).toMatchObject({ lyricsRomanization: true, lyricsTranslation: true, upForGrabs: true });
	expect(s).not.toHaveProperty('handoffMs');
	for (const [patch, field] of [
		[{ handoffMs: 2500 }, 'handoffMs'],
		[{ lyricsTranslation: 'yes' }, 'lyricsTranslation'],
		[{ upForGrabs: 1 }, 'upForGrabs']
	] as const) {
		const res = await put({ patch });
		expect(res.status, JSON.stringify(patch)).toBe(400);
		expect(await fieldOf(res), JSON.stringify(patch)).toBe(field);
	}
});

test('PUT: the outside shelves (#6103) are a party setting, replaced whole and kept; a malformed one writes nothing', async () => {
	const { settings } = installApp();
	expect((await data(await GET({ cookies } as never))).listShelves).toEqual({
		kinds: ['editorial', 'chart'],
		regions: [],
		tags: []
	});
	const picked: ListShelves = { kinds: ['tag'], regions: ['JP', 'KR'], tags: ['city pop', 'アニソン'] };
	expect((await data(await put({ patch: { listShelves: picked } }))).listShelves).toEqual(picked);
	expect(settings.getRoom(ROOM).listShelves).toEqual(picked);
	for (const listShelves of [
		{ kinds: ['tag'], regions: [] },
		{ kinds: ['tag'], regions: ['jp'], tags: [] },
		{ kinds: ['tag', 'tag'], regions: [], tags: [] },
		{ kinds: ['radio'], regions: [], tags: [] },
		{ kinds: [], regions: [], tags: [' padded'] },
		{ kinds: [], regions: [], tags: ['x'.repeat(41)] },
		{ kinds: [], regions: ['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG'], tags: [] },
		{ kinds: [], regions: [], tags: [], more: 1 }
	]) {
		const res = await put({ patch: { listShelves } });
		expect(res.status, JSON.stringify(listShelves)).toBe(400);
		expect(await fieldOf(res)).toBe('listShelves');
	}
	expect(settings.getRoom(ROOM).listShelves).toEqual(picked);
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
