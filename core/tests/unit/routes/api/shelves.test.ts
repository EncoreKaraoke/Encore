// ENC-API-047 (D-10): Discover's history shelves and their See-all pages, through the real handlers.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb, seedCheerers, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { DEVICE_COOKIE, PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NIGHT_GAP_MS, NightLog, type TurnEnd } from '$lib/server/nights/repository';
import { GET as shelves } from '$routes/api/room/shelves/+server';
import { GET as seeAll } from '$routes/api/room/shelves/[id]/+server';
import { GET as history } from '$routes/api/room/history/+server';
import { pageFor, shelvesFor, type ShelfSource } from '$lib/server/shelves/shelves';
import { thumbKey } from '$lib/server/media/thumbs';
import { Crates } from '$lib/server/crates/repository';
import { Playlists } from '$lib/server/playlists/repository';
import {
	EMPTY_SONG_PROFILE,
	type ApiError,
	type ApiOk,
	type Media,
	type Phase,
	type Shelf,
	type Song,
	type RoomHistory,
	type ShelfPage
} from '$lib/contract';
import { routeEvent } from '../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const DAY = 86_400_000;

const media = (id: string, ready = true): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: `Song ${id}`,
	durationSec: 200,
	stemStatus: ready ? 'ready' : 'queued',
	lyricsStatus: 'ready',
	...(ready ? { instrumentalRef: `derived/stems/${id}-instrumental.flac` } : {}),
	songProfile: EMPTY_SONG_PROFILE
});

function installApp(ids: string[], notReady: string[] = []) {
	const db = migratedDb();
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	seedRows(db, { participants: ['s1'], room: 'an-earlier-room', media: [...ids, ...notReady] });
	const app = {
		db,
		rooms,
		crates: new Crates(db),
		playlists: new Playlists(db),
		phase: 'peak' as Phase,
		phases: { view: () => ({ phase: app.phase }) },
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playLog: new PlayLog(db),
		workerHub: { canMake: () => true },
		jobs: { songFailed: () => false },
		mediaById: new Map(
			[...ids.map((id) => media(id)), ...notReady.map((id) => media(id, false))].map((m) => [m.id, m])
		),
		pendingDeletes: new Set<string>(),
		state: { entries: [] as Record<string, unknown>[] },
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
type App = ReturnType<typeof installApp>;

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const jar = (initial: Record<string, string> = {}) => {
	const values = new Map(Object.entries(initial));
	return { get: (n: string) => values.get(n), set: (n: string, v: string) => void values.set(n, v) };
};
const guest = (app: App, personId: string | null = null) =>
	jar({ [SESSION_COOKIE]: app.singers.create('Theo', 1, T0, app.activeRoomId, personId).sessionToken });

function event(cookies: ReturnType<typeof jar>, path: string, params: Record<string, string> = {}) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, { headers: { host: '192.168.1.20:3000' } });
	return routeEvent({ request, url, cookies, params, route: { id: path } }) as never;
}

let seq = 0;
/** One turn ended at `at` after `playedMs` of playback, with `cheers` people cheering. */
function sang(
	app: App,
	mediaId: string,
	at: number,
	o: { cheers?: number; end?: TurnEnd; personId?: string; playedMs?: number } = {}
) {
	const entryId = `e${++seq}`;
	app.nights.record(
		{
			roomId: app.activeRoomId,
			singerId: 's1',
			personId: o.personId ?? null,
			mediaId,
			entryId,
			startedAt: at - (o.playedMs ?? 200_000),
			endedAt: at,
			end: o.end ?? 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{
			keyChanges: 0,
			cheerers: seedCheerers(
				app.db,
				Array.from({ length: o.cheers ?? 0 }, (_, i) => `p${i}`),
				at,
				'an-earlier-room'
			)
		}
	);
}

async function answer<T>(res: Response) {
	return { status: res.status, body: (await res.json()) as ApiOk<T> | ApiError };
}
async function discover(app: App, cookies = guest(app), q = '') {
	const { status, body } = await answer<Shelf[]>(await shelves(event(cookies, `/api/room/shelves${q}`)));
	expect(status).toBe(200);
	return (body as ApiOk<Shelf[]>).data;
}
const ids = (s: Shelf | ShelfPage | undefined) => s?.songs.map((x) => x.id);

test('D-10: with no history Ready tonight stands in, most played first; an empty shelf is not sent', async () => {
	const app = installApp(['a', 'b', 'c'], ['p']);
	app.playLog.record('c', 'x1', T0);
	app.playLog.record('c', 'x2', T0);
	app.playLog.record('b', 'x3', T0);
	const got = await discover(app);
	expect(got.map((s) => s.id)).toEqual(['ready-tonight']);
	expect(got[0]).toMatchObject({ title: 'shelf.ready-tonight.title', seeAll: true });
	expect(ids(got[0])).toEqual(['c', 'b', 'a']);
	// A library with nothing ready and no history sends no shelf at all.
	expect(await discover(installApp([], ['p']))).toEqual([]);
});

test("#4084: no shelf names another singer's hidden Surprise song; its singer still sees it", async () => {
	const app = installApp(['a', 'b', 'c', 'secret']);
	const alice = app.singers.create('Alice', 2, T0, app.activeRoomId);
	app.state.entries.push({
		id: 'e-surprise',
		singerId: alice.id,
		mediaId: 'secret',
		status: 'queued',
		surprise: true,
		addedAt: T0
	});
	expect(ids((await discover(app))[0])).toEqual(['a', 'b', 'c']);
	expect(ids((await discover(app, jar({ [SESSION_COOKIE]: alice.sessionToken })))[0])).toContain('secret');
});

test('D-10: room loves is most sung, then most cheered, in the last 90 days; a failed turn was not sung', async () => {
	const app = installApp(['a', 'b', 'c', 'd', 'old']);
	const now = T0 + 10 * DAY;
	sang(app, 'a', now - 3 * DAY, { cheers: 1 });
	sang(app, 'b', now - 3 * DAY, { cheers: 5 });
	sang(app, 'c', now - 4 * DAY);
	sang(app, 'c', now - 4 * DAY + 1000);
	sang(app, 'd', now - 3 * DAY, { end: 'failed' });
	sang(app, 'old', now - 91 * DAY);
	app.clock = now;
	const got = await discover(app);
	// Ready tonight is never sent beside room loves; sung tonight waits for three songs.
	expect(got.map((s) => s.id)).toEqual(['room-loves']);
	expect(got[0]).toMatchObject({ title: 'shelf.room-loves.title' });
	expect(got[0]).not.toHaveProperty('caption'); // R5-10: the heading says it
	expect(ids(got[0])).toEqual(['c', 'b', 'a']);
});

test('D-10: sung tonight shows from three songs, newest first, and a song may sit on two shelves (no dedupe)', async () => {
	const app = installApp(['a', 'b', 'c', 'gone']);
	sang(app, 'a', T0);
	sang(app, 'b', T0 + 60_000);
	app.clock = T0 + 120_000;
	// Two songs sung: neither history shelf reaches the floor of 3, so Ready tonight stands in.
	expect((await discover(app)).map((s) => s.id)).toEqual(['ready-tonight']);
	sang(app, 'c', T0 + 120_000);
	sang(app, 'gone', T0 + 130_000);
	app.pendingDeletes.add('gone');
	app.clock = T0 + 200_000;
	const got = await discover(app);
	expect(got.map((s) => s.id)).toEqual(['room-loves', 'sung-tonight']);
	expect(ids(got[1])).toEqual(['c', 'b', 'a']);
	expect(ids(got[0])).toContain('c');
	// The night is over once its last turn is more than the gap behind: no sung tonight.
	app.clock = T0 + 130_000 + NIGHT_GAP_MS;
	expect((await discover(app)).map((s) => s.id)).toEqual(['room-loves']);
});

test('DL-BLD-59: a skip under 30 s was not sung; a skip at 45 s and End song at 60 s were; a failed turn never is', async () => {
	const app = installApp(['done', 'skip10', 'skip45', 'end60', 'failed']);
	const { person, token } = app.people.create('Jo', 1, T0);
	const turns: [string, TurnEnd, number][] = [
		['done', 'finished', 200_000],
		['skip10', 'skipped', 10_000],
		['skip45', 'skipped', 45_000],
		// End song ends the turn as a skip.
		['end60', 'skipped', 60_000],
		['failed', 'failed', 200_000]
	];
	turns.forEach(([id, end, playedMs], i) => sang(app, id, T0 + i * 300_000, { end, playedMs, personId: person.id }));
	const sung = ['done', 'skip45', 'end60'];
	const tonight = app.nights.currentNight(app.activeRoomId, T0 + 2_000_000);
	expect(app.nights.roomFavourites(app.activeRoomId, 0).sort()).toEqual([...sung].sort());
	expect(app.nights.nightSongs(tonight!).sort()).toEqual([...sung].sort());
	// The same night, read as a kept person's last time from the next night.
	app.clock = T0 + NIGHT_GAP_MS + DAY;
	expect(app.nights.lastNightSongs(person.id, null)).toEqual(sung);
	const kept = await discover(
		app,
		jar({
			[SESSION_COOKIE]: app.singers.create('Jo', 1, app.clock, app.activeRoomId, person.id).sessionToken,
			[DEVICE_COOKIE]: token
		})
	);
	expect(ids(kept.find((s) => s.id === 'you-sang-last-time'))).toEqual(sung);
});

test('DL-BLD-54: every history shelf needs 3 songs; one with 2 is omitted and one with 3 is sent', () => {
	const lib = ['a', 'b', 'c'].map((id) => media(id));
	const src = (n: number, ready = lib.slice(0, n)): ShelfSource => ({
		roomLoves: () => lib.slice(0, n).map((m) => m.id),
		sungTonight: () => lib.slice(0, n).map((m) => m.id),
		lastTime: () => lib.slice(0, n).map((m) => m.id),
		library: () => ready,
		plays: () => new Map(),
		leadCrate: () => null,
		hasCrates: () => false,
		hasPlaylists: () => false
	});
	expect(shelvesFor(src(2, []))).toEqual([]);
	expect(shelvesFor(src(3)).map((s) => s.id)).toEqual(['room-loves', 'sung-tonight', 'you-sang-last-time']);
});

test('#3815: Ready tonight, standing in with no other shelf, is sent from 1 song; with none, nothing is', () => {
	const lib = ['a', 'b', 'c'].map((id) => media(id));
	const readyOnly = (n: number, history = 0): ShelfSource => ({
		roomLoves: () => lib.slice(0, history).map((m) => m.id),
		sungTonight: () => [],
		lastTime: () => [],
		library: () => lib.slice(0, n),
		plays: () => new Map(),
		leadCrate: () => null,
		hasCrates: () => false,
		hasPlaylists: () => false
	});
	expect(shelvesFor(readyOnly(0))).toEqual([]);
	for (const n of [1, 2, 3]) {
		const got = shelvesFor(readyOnly(n));
		expect(got.map((s) => s.id)).toEqual(['ready-tonight']);
		expect(ids(got[0])).toHaveLength(n);
	}
	// A history shelf under the floor is still not sent, and Ready tonight stands in for it.
	expect(shelvesFor(readyOnly(2, 2)).map((s) => s.id)).toEqual(['ready-tonight']);
	// Once a history shelf is sent, Ready tonight is not.
	expect(shelvesFor(readyOnly(3, 3)).map((s) => s.id)).toEqual(['room-loves']);
});

test('#6231: a featured built-in shelf leads, ahead of the lead crate, once, and on its own minimum', () => {
	const lib = ['a', 'b', 'c'].map((id) => media(id));
	const three = () => lib.map((m) => m.id);
	const src = (featured: ShelfSource['featuredShelf'], lastTime = three): ShelfSource => ({
		roomLoves: three,
		sungTonight: three,
		lastTime,
		library: () => lib,
		plays: () => new Map(),
		leadCrate: () => ({ name: 'Belters', songIds: ['a', 'b', 'c'] }),
		hasCrates: () => false,
		hasPlaylists: () => false,
		featuredShelf: featured
	});
	expect(shelvesFor(src(() => 'you-sang-last-time')).map((s) => s.id)).toEqual([
		'you-sang-last-time',
		'featured-crate',
		'room-loves',
		'sung-tonight'
	]);
	// Ready tonight, otherwise only a stand-in, leads when featured.
	expect(shelvesFor(src(() => 'ready-tonight')).map((s) => s.id)[0]).toBe('ready-tonight');
	// A featured shelf this phone has too few songs for is not sent: the rest keep their order.
	const one = () => ['a'];
	const few = src(() => 'you-sang-last-time', one);
	expect(shelvesFor(few).map((s) => s.id)).toEqual(['featured-crate', 'room-loves', 'sung-tonight']);
	expect(shelvesFor(src(() => null)).map((s) => s.id)[0]).toBe('featured-crate');
});

test('D-10: you sang last time is a kept person’s previous night, for the phone that proves it; a guest never gets one', async () => {
	const app = installApp(['a', 'b', 'c', 'd']);
	const { person, token } = app.people.create('Jo', 1, T0);
	sang(app, 'b', T0, { personId: person.id });
	sang(app, 'a', T0 + 60_000, { personId: person.id });
	sang(app, 'd', T0 + 120_000, { personId: person.id });
	const tonight = T0 + NIGHT_GAP_MS + DAY;
	sang(app, 'c', tonight, { personId: person.id });
	app.clock = tonight + 1000;
	// The real handler, with tonight's session and this phone's device cookie naming the same person.
	const session = app.singers.create('Jo', 1, app.clock, app.activeRoomId, person.id).sessionToken;
	const kept = await discover(app, jar({ [SESSION_COOKIE]: session, [DEVICE_COOKIE]: token }));
	expect(kept.map((s) => s.id)).toEqual(['room-loves', 'you-sang-last-time']);
	expect(ids(kept[1])).toEqual(['b', 'a', 'd']);
	// The same session without the device cookie is tonight's guest: no last time.
	expect((await discover(app, jar({ [SESSION_COOKIE]: session }))).map((s) => s.id)).toEqual(['room-loves']);
});

test('D-10: a live session from another room sees no shelves', async () => {
	const app = installApp(['a', 'b', 'c']);
	['a', 'b', 'c'].forEach((id, i) => sang(app, id, T0 + i * 1000));
	app.clock = T0 + 10_000;
	const old = jar({ [SESSION_COOKIE]: app.singers.create('Theo', 1, T0, 'an-earlier-room').sessionToken });
	expect((await answer(await shelves(event(old, '/api/room/shelves')))).body).toEqual({
		ok: false,
		code: 'not_joined',
		retryable: false
	});
	expect((await seeAll(event(old, '/x', { id: 'room-loves' }))).status).toBe(401);
	// A session in the room on now gets them.
	expect((await discover(app)).map((s) => s.id)).toEqual(['room-loves', 'sung-tonight']);
});

test('D-10: Discover needs a joined caller and a known phase', async () => {
	const app = installApp(['a']);
	const code = async (cookies: ReturnType<typeof jar>, q: string) => {
		const { status, body } = await answer(await shelves(event(cookies, `/api/room/shelves${q}`)));
		return [status, body.ok ? 'ok' : body.code];
	};
	expect(await code(jar(), '?phase=peak')).toEqual([401, 'not_joined']);
	expect(await code(guest(app), '?phase=midnight')).toEqual([400, 'bad_request']);
	for (const phase of ['warmup', 'peak', 'late'])
		expect(await code(guest(app), `?phase=${phase}`)).toEqual([200, 'ok']);
});

test('D-10: See all pages 50 at a time with the full list’s total and readyCount; f takes only ready', async () => {
	const ready = Array.from({ length: 55 }, (_, i) => `r${String(i).padStart(2, '0')}`);
	const prep = ['p1', 'p2', 'p3', 'p4', 'p5'];
	const app = installApp(ready, prep);
	[...prep, ...ready].forEach((id, i) => sang(app, id, T0 + i * 1000));
	app.clock = T0 + DAY;
	const me = guest(app);
	const page = async (q: string, id = 'room-loves') => answer<ShelfPage>(await seeAll(event(me, `/x${q}`, { id })));

	const first = await page('');
	expect(first.status).toBe(200);
	const p1 = (first.body as ApiOk<ShelfPage>).data;
	expect(p1).toMatchObject({
		shelf: 'room-loves',
		title: 'shelf.room-loves.title',
		total: 60,
		readyCount: 55,
		next: '50'
	});
	expect(p1.songs).toHaveLength(50);
	const p2 = ((await page('?cursor=50')).body as ApiOk<ShelfPage>).data;
	expect(p2.songs).toHaveLength(10);
	expect(p2.next).toBeUndefined();
	expect(new Set([...ids(p1)!, ...ids(p2)!]).size).toBe(60);

	const readyOnly = ((await page('?f=ready')).body as ApiOk<ShelfPage>).data;
	expect(readyOnly).toMatchObject({ total: 60, readyCount: 55, next: '50' });
	expect(readyOnly.songs.every((s) => s.state === 'ready')).toBe(true);
	const readyRest = ((await page('?f=ready&cursor=50')).body as ApiOk<ShelfPage>).data;
	expect(readyRest.songs).toHaveLength(5);
	expect(readyRest.next).toBeUndefined();

	const err = async (q: string, id?: string) => {
		const { status, body } = await page(q, id);
		return [status, body.ok ? 'ok' : body.code];
	};
	expect(await err('?f=duet')).toEqual([400, 'bad_request']);
	expect(await err('?cursor=-1')).toEqual([400, 'bad_request']);
	expect(await err('?cursor=abc')).toEqual([400, 'bad_request']);
	expect(await err('', 'featured-crate')).toEqual([404, 'not_found']);
	expect(await err('', 'nope')).toEqual([404, 'not_found']);
	expect(await err('', 'ready-tonight')).toEqual([200, 'ok']);
	expect((await answer(await seeAll(event(jar(), '/x', { id: 'room-loves' })))).status).toBe(401);
});

/** A crate of `songs`, linked to `phase`. */
function crate(app: App, name: string, songs: string[], phase: Phase | null = null) {
	const row = app.crates.create(app.activeRoomId, name, phase, 's1', T0);
	for (const id of songs) app.crates.addItem(row.id, id, T0);
	return row;
}

test('D-10: the server’s order is the prototype’s: lead crate, room loves, sung tonight, crates, your playlists, last time', () => {
	const lib = ['a', 'b', 'c'].map((id) => media(id));
	const three = () => lib.map((m) => m.id);
	const src: ShelfSource = {
		roomLoves: three,
		sungTonight: three,
		lastTime: three,
		library: () => lib,
		plays: () => new Map(),
		leadCrate: () => ({ name: 'Belters', songIds: ['c', 'gone', 'a'] }),
		hasCrates: () => true,
		hasPlaylists: () => true
	};
	const got = shelvesFor(src);
	expect(got.map((s) => s.id)).toEqual([
		'featured-crate',
		'room-loves',
		'sung-tonight',
		'crates',
		'your-playlists',
		'you-sang-last-time'
	]);
	// The lead crate is titled with its name, in its order, without songs that left the library.
	expect(got[0]).toMatchObject({ title: 'Belters', seeAll: true });
	expect(ids(got[0])).toEqual(['c', 'a']);
	// The two markers carry no songs: the client fills them from the crates and playlists reads.
	expect(got.filter((s) => s.id === 'crates' || s.id === 'your-playlists')).toEqual([
		{ id: 'crates', title: 'shelf.crates.title', songs: [], seeAll: true },
		{ id: 'your-playlists', title: 'shelf.your-playlists.title', songs: [], seeAll: true }
	]);
});

test('#5484: shelf songs carry the box’s cover path as `art`, as Search’s do; off the allowlist or none carries none', () => {
	const cover = 'https://i.ytimg.com/vi/a/mqdefault.jpg';
	const lib = [
		{ ...media('a'), thumbnail: cover },
		{ ...media('b'), thumbnail: 'https://evil.example/b.jpg' },
		media('c')
	];
	const art = { a: `/api/songs/a/cover?v=${thumbKey(cover).slice(0, 12)}`, b: undefined, c: undefined };
	const three = () => lib.map((m) => m.id);
	const src = (history: boolean): ShelfSource => ({
		roomLoves: history ? three : () => [],
		sungTonight: history ? three : () => [],
		lastTime: history ? three : () => [],
		library: () => lib,
		plays: () => new Map(),
		leadCrate: () => (history ? { name: 'Belters', songIds: three() } : null),
		hasCrates: () => false,
		hasPlaylists: () => false
	});
	const arts = (songs: Song[]) => Object.fromEntries(songs.map((s) => [s.id, s.art]));
	// Every song shelf Discover draws: the lead crate, the history shelves, and Ready tonight standing in.
	const shelves = [...shelvesFor(src(true)), ...shelvesFor(src(false))];
	expect(shelves.map((s) => s.id)).toEqual([
		'featured-crate',
		'room-loves',
		'sung-tonight',
		'you-sang-last-time',
		'ready-tonight'
	]);
	for (const s of shelves) expect(arts(s.songs)).toEqual(art);
	// See all's rows too.
	const page = pageFor(src(true), 'room-loves', null, null);
	expect(page === 'bad_request' ? page : arts(page.songs)).toEqual(art);
});

test('D-09/D-10: the lead crate is the featured one, else the asked phase’s', async () => {
	const app = installApp(['a', 'b', 'c', 'd']);
	const late = crate(app, 'Last call', ['a', 'b', 'c'], 'late');
	const peak = crate(app, 'Belters', ['d', 'c', 'b'], 'peak');
	// Nothing featured: the room's phase (peak) picks Belters; `?phase=late` picks Last call.
	expect((await discover(app))[0]).toMatchObject({ id: 'featured-crate', title: 'Belters' });
	expect(ids((await discover(app, guest(app), '?phase=late'))[0])).toEqual(['a', 'b', 'c']);
	// Featured by hand wins over the phase.
	app.rooms.setFeatured(app.activeRoomId, peak.id, 's1', T0);
	const got = await discover(app, guest(app), '?phase=late');
	expect(got[0]).toMatchObject({ id: 'featured-crate', title: 'Belters' });
	// A lead crate is a song shelf, so Ready tonight does not stand in beside it.
	expect(got.map((s) => s.id)).not.toContain('ready-tonight');
	// A hidden featured crate gives way to the phase's.
	app.crates.patch(app.activeRoomId, peak.id, { hidden: true }, T0);
	expect((await discover(app, guest(app), '?phase=late'))[0]).toMatchObject({ title: 'Last call' });
	app.crates.patch(app.activeRoomId, late.id, { hidden: true }, T0);
	expect((await discover(app, guest(app), '?phase=late')).map((s) => s.id)).not.toContain('featured-crate');
});

test('#5294 (G-05 §11): a featured crate under 3 ready songs stops leading, and the phase’s crate leads', async () => {
	const app = installApp(['a', 'b', 'c', 'd', 'e']);
	crate(app, 'Last call', ['a', 'b', 'c'], 'late');
	const few = crate(app, 'Hers', ['d', 'e']);
	app.rooms.setFeatured(app.activeRoomId, few.id, 's1', T0);
	const got = await discover(app, guest(app), '?phase=late');
	expect(got[0]).toMatchObject({ id: 'featured-crate', title: 'Last call' });
	expect(got.map((s) => s.title)).not.toContain('Hers');
});

test('D-10: the crates marker needs a crate guests can browse; your playlists needs one of the caller’s', async () => {
	const app = installApp(['a', 'b', 'c']);
	// No crate, no playlist: Ready tonight alone, as before.
	expect((await discover(app)).map((s) => s.id)).toEqual(['ready-tonight']);
	// A crate under 3 ready songs is not on Discover; one with 3 is.
	crate(app, 'Duets', ['a', 'b']);
	expect((await discover(app)).map((s) => s.id)).not.toContain('crates');
	crate(app, 'Belters', ['a', 'b', 'c']);
	expect((await discover(app)).map((s) => s.id)).toContain('crates');
	// Another singer's playlist is not this caller's.
	const theo = app.singers.create('Theo', 1, T0, app.activeRoomId);
	const maya = app.singers.create('Maya', 2, T0, app.activeRoomId);
	app.playlists.create({ singerId: maya.id, personId: null }, 'Hers', T0);
	const asTheo = () => discover(app, jar({ [SESSION_COOKIE]: theo.sessionToken }));
	expect((await asTheo()).map((s) => s.id)).not.toContain('your-playlists');
	app.playlists.create({ singerId: theo.id, personId: null }, 'Belters', T0);
	expect((await asTheo()).map((s) => s.id)).toContain('your-playlists');
});

test('#2881: the room history is for a joined caller, aggregate only, by canonical artist', async () => {
	const app = installApp(['a', 'b', 'c']);
	app.mediaById.get('a')!.artistCanonical = 'Queen';
	app.mediaById.get('b')!.artistCanonical = 'ABBA';
	app.clock = T0 + 100 * DAY;
	['a', 'a', 'b', 'c'].forEach((id, i) => app.playLog.record(id, `h${i}`, app.clock - i * 8 * DAY));
	const old = jar({ [SESSION_COOKIE]: app.singers.create('Theo', 1, T0, 'an-earlier-room').sessionToken });
	expect((await history(event(old, '/api/room/history'))).status).toBe(401);
	expect((await history(event(jar(), '/api/room/history'))).status).toBe(401);
	const { status, body } = await answer<RoomHistory>(await history(event(guest(app), '/api/room/history')));
	expect(status).toBe(200);
	expect(body).toEqual({
		ok: true,
		data: {
			sung: 4,
			weeks: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
			artists: [
				{ name: 'Queen', sings: 2 },
				{ name: 'ABBA', sings: 1 }
			]
		}
	});
});
