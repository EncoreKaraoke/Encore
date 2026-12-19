// Sweep 6 (#4084): a song only someone else's hidden Surprise turn names (#1463) is kept out of /api/library for every
// other phone (maskLibrary), and so out of D-36's search and song detail; its own singer still sees it.
import { test, expect, afterEach } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SingerRepository, SESSION_COOKIE } from '$lib/server/singers/repository';
import { PeopleRepository } from '$lib/server/people/repository';
import { RoomRepository } from '$lib/server/rooms/repository';
import { PlayLog } from '$lib/server/media/play-log-repository';
import { NightLog } from '$lib/server/nights/repository';
import { Playlists } from '$lib/server/playlists/repository';
import { Crates } from '$lib/server/crates/repository';
import { SearchLog } from '$lib/server/songs/search-log-repository';
import { PresenceTracker } from '$lib/server/realtime/presence';
import { maskLibrary } from '$lib/server/realtime/surprise';
import { GET as search } from '$routes/api/songs/search/+server';
import { GET as detail } from '$routes/api/songs/[mediaId]/+server';
import { routeEvent } from '../../server/http/route-event';
import { EMPTY_SONG_PROFILE, type Media, type SearchLibraryResult } from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');
const T0 = 1_700_000_000_000;

const media = (id: string, title: string, ready: boolean): Media => ({
	id,
	source: 'youtube',
	sourceRef: `ref-${id}`,
	title,
	artist: 'Band',
	durationSec: 200,
	stemStatus: ready ? 'ready' : 'none',
	lyricsStatus: 'ready',
	...(ready ? { instrumentalRef: `derived/stems/${id}-instrumental.flac` } : {}),
	songProfile: EMPTY_SONG_PROFILE
});

function installApp(songs: Media[]) {
	const db = migratedDb();
	const room = new RoomRepository(db).ensureActive(T0);
	const app = {
		db,
		activeRoomId: room.id,
		singers: new SingerRepository(db),
		people: new PeopleRepository(db),
		nights: new NightLog(db),
		playLog: new PlayLog(db),
		playlists: new Playlists(db),
		crates: new Crates(db),
		searchLog: new SearchLog(db),
		presence: new PresenceTracker(),
		mediaById: new Map(songs.map((m) => [m.id, m])),
		restoringMedia: () => false,
		pendingDeletes: new Set<string>(),
		state: { entries: [] as Record<string, unknown>[] },
		workerHub: { canMake: () => true, makeSecPerAudioSec: () => null },
		jobs: { songFailed: () => false },
		clock: T0,
		now: () => app.clock
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = app;
	return app;
}
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const jar = (token?: string) => ({ get: (n: string) => (n === SESSION_COOKIE ? token : undefined), set: () => {} });
function event(token: string, path: string, params: Record<string, string> = {}) {
	const url = new URL(path, 'http://192.168.1.20:3000');
	const request = new Request(url, { headers: { host: url.host } });
	return routeEvent({
		request,
		url,
		cookies: jar(token),
		params,
		getClientAddress: () => '10.1.0.9',
		route: { id: path }
	}) as never;
}

for (const ready of [true, false]) {
	test(`#1463: another singer's hidden surprise (${ready ? 'ready' : 'being made'}) is not listed by library search`, async () => {
		const secret = media('m-secret', 'Bohemian Rhapsody', ready);
		const app = installApp([secret, media('m-open', 'Bohemian Like You', true)]);
		const alice = app.singers.create('Alice', 1, T0, app.activeRoomId);
		const bob = app.singers.create('Bob', 2, T0, app.activeRoomId);
		// Alice's turn is a surprise: every other phone sees "Surprise song" until it starts.
		app.state.entries.push({
			id: 'e-surprise',
			singerId: alice.id,
			mediaId: secret.id,
			status: 'queued',
			surprise: true,
			addedAt: T0
		});

		// The library route's rule for Bob: the song is not his to see.
		const masked = maskLibrary([...app.mediaById.values()], [], [], app.state.entries as never, bob.id, app.mediaById);
		expect(masked.library.map((m) => m.id)).not.toContain(secret.id);

		const r = await search(event(bob.sessionToken, '/api/songs/search?q=bohemian&part=library'));
		expect(r.status).toBe(200);
		const data = ((await r.json()) as { data: SearchLibraryResult }).data;
		// Bob's search does not list Alice's surprise by its own id and title (#4084).
		expect(data.ready.map((s) => s.id)).toEqual(['m-open']);

		// Alice, whose surprise it is, still finds it.
		const own = await search(event(alice.sessionToken, '/api/songs/search?q=bohemian&part=library'));
		const mine = ((await own.json()) as { data: SearchLibraryResult }).data;
		expect([...mine.ready, ...mine.cant].map((s) => s.id).sort()).toEqual(['m-open', 'm-secret']);
	});
}

test("#4084: another singer's hidden surprise is no song to song detail; its singer still gets it", async () => {
	const secret = media('m-secret', 'Bohemian Rhapsody', true);
	const app = installApp([secret, media('m-open', 'Bohemian Like You', true)]);
	const alice = app.singers.create('Alice', 1, T0, app.activeRoomId);
	const bob = app.singers.create('Bob', 2, T0, app.activeRoomId);
	app.state.entries.push({
		id: 'e-surprise',
		singerId: alice.id,
		mediaId: secret.id,
		status: 'queued',
		surprise: true,
		addedAt: T0
	});
	const path = `/api/songs/${secret.id}`;
	expect((await detail(event(bob.sessionToken, path, { mediaId: secret.id }))).status).toBe(404);
	expect((await detail(event(alice.sessionToken, path, { mediaId: secret.id }))).status).toBe(200);
	expect((await detail(event(bob.sessionToken, '/api/songs/m-open', { mediaId: 'm-open' }))).status).toBe(200);
});
