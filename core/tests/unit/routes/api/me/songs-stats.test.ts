// NEW-05 and NEW-06 (ENC-NGBE-003/-005): Sung before with the key and guide an add would use, saving them per song,
// and the You hero's three totals, all read from the rows Your nights lists.
import { afterEach, expect, test } from 'bun:test';
import { quietOutbox } from '$lib/server/ports/room-outbox';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { HostKey } from '$lib/server/host-key';
import { KeySessions } from '$lib/server/admin/key-sessions-repository';
import { createSigner } from '$lib/server/signed-token';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { AuthoritativeState } from '$lib/server/state/store';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { NIGHT_GAP_MS, NightLog } from '$lib/server/nights/repository';
import { recordTurn } from '$lib/server/nights/service';
import { Playlists } from '$lib/server/playlists/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { LyricsReports } from '$lib/server/songs/lyrics-reports-repository';
import { exportFor } from '$lib/server/songs/service';
import { handlePlayerCommand, handleTelemetry } from '$lib/server/realtime/player';
import { songPrefs } from '$lib/server/db/schema';
import { GET as listSongs } from '$routes/api/me/songs/+server';
import { PUT as putPrefs } from '$routes/api/me/songs/[mediaId]/prefs/+server';
import { GET as getStats } from '$routes/api/me/stats/+server';
import { PUT as putKeep } from '$routes/api/me/nights/keep/+server';
import { POST as keepPost } from '$routes/api/me/keep/+server';
import { EMPTY_SONG_PROFILE, type Media, type ServerEvent } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
const ORIGIN = 'http://192.168.1.20:3000';
const T0 = 1_700_000_000_000;
const IDS = ['m1', 'm2', 'm3'];

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: `Song ${id}`,
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

function installApp() {
	const db = seedRows(migratedDb(), { media: IDS });
	const rooms = new RoomRepository(db);
	const room = rooms.ensureActive(T0);
	seedRows(db, { participants: ['fan-0', 'fan-1', 'fan-2'], room: room.id });
	const app = {
		db,
		rooms,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playlists: new Playlists(db),
		searchLog: new SearchLog(db),
		lyricsReports: new LyricsReports(db),
		hostKey: new HostKey(new KeySessions(db), 'correct-horse-battery-staple-test'),
		signer: createSigner(),
		playLog: new PlayLog(db),
		settings: new SettingsRepository(db),
		state: new AuthoritativeState(),
		presence: new PresenceTracker(),
		workerHub: { canMake: () => true },
		mediaById: new Map(IDS.map((id) => [id, song(id)])),
		publish: (_e: ServerEvent) => {},
		outbox: quietOutbox(),
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	const deps: HubDeps = {
		state: app.state,
		publish: () => {},
		mediaById: app.mediaById,
		onNowPlaying: (e) => e && app.playLog.record(e.mediaId, e.id, app.now()),
		onSang: (id) => app.singers.markSang(id, app.now()),
		onKeyChanged: (id) => app.nights.keyChanged(id),
		onTurnEnded: (entry, end, endedWith) => recordTurn(app as never, entry, end, endedWith, (w) => w())
	};
	return { app, deps };
}
type App = ReturnType<typeof installApp>['app'];

afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

function phone(token: string) {
	const values = new Map([[SESSION_COOKIE, token]]);
	return {
		values,
		cookies: {
			get: (n: string) => values.get(n),
			set: (n: string, v: string) => void values.set(n, v),
			delete: (n: string) => void values.delete(n)
		}
	};
}
type Phone = ReturnType<typeof phone>;

function event(path: string, method: string, p: Phone, body?: unknown, params: Record<string, string> = {}) {
	const url = new URL(path, ORIGIN);
	const request = new Request(url, {
		method,
		headers: { host: '192.168.1.20:3000', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	return routeEvent({ request, url, cookies: p.cookies, route: { id: path }, locals: {}, params }) as never;
}

function guest(app: App, name: string) {
	const s = app.singers.create(name, 1, app.now(), app.activeRoomId);
	return { singer: s, p: phone(s.sessionToken) };
}

let seq = 0;
/** One finished turn of `mediaId`, at the key and guide given, with `cheers` people cheering. */
function sing(app: App, deps: HubDeps, singerId: string, mediaId: string, o: { key?: number; guide?: number } = {}) {
	const id = `e${++seq}`;
	app.state.applyQueueOp({
		op: 'line.add',
		entry: { id, mediaId, singerId, status: 'queued', rotationSeq: -1, addedAt: seq, guideLevel: o.guide }
	});
	handlePlayerCommand({ cmd: 'play' }, deps);
	if (o.key) handlePlayerCommand({ cmd: 'key', entryId: id, semitones: o.key }, { ...deps, actorSingerId: singerId });
	app.clock += 1000;
	return id;
}
function finish(app: App, deps: HubDeps, id: string) {
	handleTelemetry({ entryId: id, positionSec: 200, ended: true }, deps);
	app.clock += 1000;
}

const data = async (res: Response | Promise<Response>) => (await (await res).json()).data;

test('AT-BE-03: Sung before shows each song once, latest first, at the key and guide it was last sung with', async () => {
	const { app, deps } = installApp();
	const { singer, p } = guest(app, 'Theo');
	finish(app, deps, sing(app, deps, singer.id, 'm1', { key: 2 }));
	finish(app, deps, sing(app, deps, singer.id, 'm2'));
	finish(app, deps, sing(app, deps, singer.id, 'm1', { key: -1, guide: 0.2 }));
	// Tonight's turns are not history until the night ends.
	expect((await data(listSongs(event('/api/me/songs', 'GET', p)))).songs).toEqual([]);
	app.clock += NIGHT_GAP_MS;
	const { songs } = await data(listSongs(event('/api/me/songs', 'GET', p)));
	expect(songs.map((s: { song: { id: string } }) => s.song.id)).toEqual(['m1', 'm2']);
	expect(songs[0]).toMatchObject({ song: { title: 'Song m1' }, keyShift: -1, guideLevel: 0.2, timesSung: 2 });
	expect(songs[1]).toMatchObject({ keyShift: 0, guideLevel: null, timesSung: 1 });
	expect(songs[0].lastSungAt).toBeGreaterThan(songs[1].lastSungAt);
});

test('a saved key and guide win over the last performance, and only a valid one for a library song is taken', async () => {
	const { app, deps } = installApp();
	const { singer, p } = guest(app, 'Theo');
	finish(app, deps, sing(app, deps, singer.id, 'm1', { key: -1 }));
	app.clock += NIGHT_GAP_MS;
	const put = (body: unknown, mediaId = 'm1') =>
		putPrefs(event(`/api/me/songs/${mediaId}/prefs`, 'PUT', p, body, { mediaId }));
	expect(await data(put({ keyShift: 2, guideLevel: 0.35 }))).toEqual({ keyShift: 2, guideLevel: 0.35 });
	const { songs } = await data(listSongs(event('/api/me/songs', 'GET', p)));
	expect(songs[0]).toMatchObject({ keyShift: 2, guideLevel: 0.35 });
	// Saving again replaces the one row.
	await put({ keyShift: 3, guideLevel: null });
	expect(app.db.select().from(songPrefs).all()).toMatchObject([{ singerId: singer.id, keyShift: 3, guideLevel: null }]);
	for (const bad of [
		{ keyShift: 8, guideLevel: null },
		{ keyShift: 1.5, guideLevel: null },
		{ keyShift: 0, guideLevel: 0.333 },
		{ keyShift: 0 },
		{ keyShift: 0, guideLevel: null, x: 1 }
	])
		expect((await put(bad)).status).toBe(400);
	expect((await put({ keyShift: 0, guideLevel: null }, 'gone')).status).toBe(404);
	// Another singer reads none of it.
	const maya = guest(app, 'Maya');
	expect((await data(listSongs(event('/api/me/songs', 'GET', maya.p)))).songs).toEqual([]);
});

test('AT-BE-06: the stats count the sung turns, the nights and the cheers of ended nights; none with Keep off', async () => {
	const { app, deps } = installApp();
	const { singer, p } = guest(app, 'Theo');
	const a = sing(app, deps, singer.id, 'm1');
	for (const fan of ['fan-0', 'fan-1']) app.nights.cheered(a, { singerId: fan }, app.now());
	finish(app, deps, a);
	finish(app, deps, sing(app, deps, singer.id, 'm2'));
	app.clock += NIGHT_GAP_MS;
	const b = sing(app, deps, singer.id, 'm1');
	app.nights.cheered(b, { singerId: 'fan-2' }, app.now());
	finish(app, deps, b);
	// A skip in the first seconds was never sung.
	const c = sing(app, deps, singer.id, 'm3');
	handlePlayerCommand({ cmd: 'skip', entryId: c }, deps);
	app.clock += NIGHT_GAP_MS;
	expect(await data(getStats(event('/api/me/stats', 'GET', p)))).toEqual({ songs: 3, nights: 2, cheers: 3 });
	await putKeep(event('/api/me/nights/keep', 'PUT', p, { keep: false }));
	expect(await data(getStats(event('/api/me/stats', 'GET', p)))).toEqual({ songs: 0, nights: 0, cheers: 0 });
	expect((await data(listSongs(event('/api/me/songs', 'GET', p)))).songs).toEqual([]);
});

test('Keep me makes a guest’s saved settings the person’s, and the export carries them', async () => {
	const { app } = installApp();
	const { singer, p } = guest(app, 'Theo');
	await putPrefs(event('/api/me/songs/m2/prefs', 'PUT', p, { keyShift: -2, guideLevel: 0.5 }, { mediaId: 'm2' }));
	expect((await keepPost(event('/api/me/keep', 'POST', p))).status).toBe(200);
	const personId = app.singers.byId(singer.id)!.personId!;
	expect(app.db.select().from(songPrefs).all()).toMatchObject([{ singerId: null, personId, mediaId: 'm2' }]);
	// A later night's singer for the same person reads them.
	const later = app.singers.create('Theo', 1, app.now(), app.activeRoomId, personId);
	expect(app.nights.prefs.allFor({ singerId: later.id, personId }).get('m2')).toEqual({
		keyShift: -2,
		guideLevel: 0.5
	});
	const file = exportFor(app as never, { singerId: later.id, personId }, later);
	expect(file.songSettings).toEqual([{ title: 'Song m2', keyShift: -2, guideLevel: 0.5 }]);
});
