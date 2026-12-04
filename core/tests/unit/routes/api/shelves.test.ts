// ENC-API-047 (D-10): Discover's history shelves and their See-all pages, through the real handlers.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PlayLog } from '$lib/server/media/play-log';
import { NIGHT_GAP_MS, NightLog, type TurnEnd } from '$lib/server/nights/repository';
import { GET as shelves } from '$routes/api/room/shelves/+server';
import { GET as seeAll } from '$routes/api/room/shelves/[id]/+server';
import { EMPTY_SONG_PROFILE, type ApiError, type ApiOk, type Media, type Shelf, type ShelfPage } from '$lib/contract';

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
	const room = new RoomRepository(db).ensureActive(T0);
	const app = {
		db,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playLog: new PlayLog(db),
		mediaById: new Map(
			[...ids.map((id) => media(id)), ...notReady.map((id) => media(id, false))].map((m) => [m.id, m])
		),
		pendingDeletes: new Set<string>(),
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
	return { request, url, cookies, params, route: { id: path } } as never;
}

let seq = 0;
/** One turn ended at `at`, with `cheers` people cheering. */
function sang(app: App, mediaId: string, at: number, o: { cheers?: number; end?: TurnEnd; personId?: string } = {}) {
	const entryId = `e${++seq}`;
	app.nights.record(
		{
			roomId: app.activeRoomId,
			singerId: 's1',
			personId: o.personId ?? null,
			mediaId,
			entryId,
			startedAt: at - 200_000,
			endedAt: at,
			end: o.end ?? 'finished',
			keyShift: 0,
			guideLevel: null
		},
		{ keyChanges: 0, cheerers: new Map(Array.from({ length: o.cheers ?? 0 }, (_, i) => [`p${i}`, at])) }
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
	expect(got[0]).toMatchObject({ title: 'shelf.room-loves.title', caption: 'shelf.room-loves.caption' });
	expect(ids(got[0])).toEqual(['c', 'b', 'a']);
});

test('D-10: sung tonight shows from three songs, newest first, and a song may sit on two shelves (no dedupe)', async () => {
	const app = installApp(['a', 'b', 'c', 'gone']);
	sang(app, 'a', T0);
	sang(app, 'b', T0 + 60_000);
	app.clock = T0 + 120_000;
	expect((await discover(app)).map((s) => s.id)).toEqual(['room-loves']);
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

test('D-10: you sang last time is a kept person’s previous night only; a guest never gets one', async () => {
	const app = installApp(['a', 'b', 'c']);
	const { person } = app.people.create('Jo', 1, T0);
	sang(app, 'b', T0, { personId: person.id });
	sang(app, 'a', T0 + 60_000, { personId: person.id });
	const tonight = T0 + NIGHT_GAP_MS + DAY;
	sang(app, 'c', tonight, { personId: person.id });
	app.clock = tonight + 1000;
	const tonightId = app.nights.currentNight(app.activeRoomId, app.clock);
	expect(app.nights.lastNightSongs(person.id, tonightId)).toEqual(['b', 'a']);
	// Without a device proving the person, the caller is tonight's guest: no last time.
	expect((await discover(app, guest(app, person.id))).map((s) => s.id)).toEqual(['room-loves']);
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
