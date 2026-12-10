// #3020: a served fixture room's song library, Discover's shelves and screens, the prototype's own.
import { expect, test } from 'bun:test';
import type { ApiOk, SearchLibraryResult, SearchOnlineResult, Shelf, ShelfPage, Song, SongDetail } from '$lib/contract';
import { buildFixture } from '$lib/server/dev/fixtures';
import {
	answerLibrary,
	fixtureCratePage,
	fixtureHistory,
	fixtureSearchLibrary,
	fixtureShelfPage,
	fixtureShelves,
	fixtureSurprise
} from '$lib/server/dev/fixture-library';

const NOW = Date.parse('2026-12-05T22:00:00Z');
const room = (at: 'arrive' | 'theo' | 'late') => buildFixture({ at, states: [], overrides: {} }, NOW);
const ids = (songs: Song[]) => songs.map((s) => s.id);
const page = (p: ShelfPage | 'bad_request') => (p === 'bad_request' ? [] : ids(p.songs));
const read = async <T>(res: Response | null) => ((await res!.json()) as ApiOk<T>).data;

test("G-07: the room's favourites most sung first without the second Valerie; last time in its night's order", () => {
	const loves = fixtureShelfPage('arrive', 'room-loves', null, null, []);
	expect(page(loves).slice(0, 3)).toEqual(['mr-brightside', 'valerie', 'dancing-queen']);
	expect(page(loves)).not.toContain('valerie-zutons');
	expect(page(fixtureShelfPage('arrive', 'you-sang-last-time', null, null, []))).toEqual([
		'back-to-black',
		'torn',
		'africa',
		'dont-go'
	]);
	// Tonight's songs, newest first.
	expect(page(fixtureShelfPage('arrive', 'sung-tonight', null, null, ['a', 'valerie', 'torn']))).toEqual([
		'torn',
		'valerie'
	]);
	expect(fixtureShelfPage('arrive', 'room-loves', 'x', null, [])).toBe('bad_request');
});

test("G-05: Discover's shelves are the route's order over the prototype's lists, the lead crate first", () => {
	const theo = fixtureShelves(room('theo'), null);
	expect(theo.map((s) => s.id)).toEqual([
		'featured-crate',
		'room-loves',
		'sung-tonight',
		'crates',
		'your-playlists',
		'you-sang-last-time'
	]);
	// The peak's crate leads: Belters, in its own order.
	expect(theo[0]).toMatchObject({ title: 'Belters', seeAll: true });
	expect(ids(theo[0]!.songs).slice(0, 3)).toEqual(['total-eclipse', 'survive', 'rolling-deep']);
	expect(theo[1]).toMatchObject({ title: 'shelf.room-loves.title' });
	expect(theo[1]).not.toHaveProperty('caption');
	// Each history shelf is its See-all list, cut to the shelf's 20.
	for (const s of theo.slice(1).filter((x) => x.songs.length))
		expect(ids(s.songs)).toEqual(
			page(fixtureShelfPage('theo', s.id as 'room-loves', null, null, room('theo').sungTonight)).slice(0, 20)
		);
	// The markers carry no songs: Discover reads the crates and playlists from their own doors.
	expect(theo.filter((s) => s.id === 'crates' || s.id === 'your-playlists').every((s) => !s.songs.length)).toBe(true);
	// Late night: Last call leads.
	expect(fixtureShelves(room('late'), null)[0]?.title).toBe('Last call');
});

test("G-05: the door answers Discover's shelves, and refuses a phase that isn't one", async () => {
	const at = (path: string) => answerLibrary(room('theo'), new URL(`http://127.0.0.1${path}`));
	expect((await read<Shelf[]>(at('/api/room/shelves')))[0]?.title).toBe('Belters');
	expect(at('/api/room/shelves?phase=peak')!.status).toBe(200);
	expect(at('/api/room/shelves?phase=noon')!.status).toBe(400);
});

test('G-06: "queen" finds the ready songs first, the one that cannot be made apart, and online versions', () => {
	const lib = fixtureSearchLibrary('arrive', 'queen', 20);
	expect(ids(lib.ready)).toEqual(['dancing-queen', 'under-pressure']);
	expect(ids(lib.cant)).toEqual(['bohemian']);
	expect(lib.total).toBe(3);
	// The prototype's play counts ride along, for C2's "Sung 5× here".
	expect(lib.ready[0]?.sung).toBe(5);
});

test('G-06-AT-07: `online-pending` holds the online part, and the library part still answers', async () => {
	const r = buildFixture({ at: 'arrive', states: ['joined', 'online-pending'], overrides: {} }, NOW);
	const at = (path: string) => answerLibrary(r, new URL(`http://127.0.0.1${path}`));
	expect(ids((await read<SearchLibraryResult>(at('/api/songs/search?q=abba'))).ready)).toEqual(['dancing-queen']);
	const online = at('/api/songs/search?q=abba&part=online')!;
	expect(online.status).toBe(200);
	const body = online.body!.getReader().read();
	const raced = await Promise.race([body.then(() => 'answered'), new Promise((ok) => setTimeout(ok, 50, 'held'))]);
	expect(raced).toBe('held');
});

test('the fixture door answers only its library reads, with the routes own checks', async () => {
	const r = room('arrive');
	const at = (path: string) => answerLibrary(r, new URL(`http://127.0.0.1${path}`));
	expect(await read<{ part: string; recent: string[] }>(at('/api/songs/search?q='))).toMatchObject({
		part: 'suggest',
		recent: ['Amy Winehouse', 'Total Eclipse', 'ABBA']
	});
	const online = await read<SearchOnlineResult>(at('/api/songs/search?q=queen&part=online'));
	expect(ids(online.online)).toEqual(['o-dq-live', 'o-bohemian']);
	expect(online.online.every((s) => s.state === 'prep')).toBe(true);
	expect((await read<SearchLibraryResult>(at('/api/songs/search?q=valer'))).ready[0]?.id).toBe('valerie');
	expect(at('/api/songs/search?q=x&limit=0')!.status).toBe(400);
	expect(at('/api/room/shelves/nope')!.status).toBe(404);
	expect(at('/api/room/shelves/room-loves')!.status).toBe(200);
	expect(at('/api/room/surprise?seed=no%20such')!.status).toBe(400);
	expect(at('/api/room/surprise?seed=42')!.status).toBe(200);
	// G-11 §6 (#4961): a seed may name the song.
	expect(at('/api/room/surprise?seed=valerie')!.status).toBe(200);
	expect(at('/api/room/crates')).toBeNull();
	expect(at('/api/library')).toBeNull();
});

test('G-11-AT-07 surprise-empty (#4961): the surprise has no pick', async () => {
	const r = buildFixture({ at: 'arrive', states: ['surprise-empty'], overrides: {} }, NOW);
	const pick = answerLibrary(r, new URL('http://127.0.0.1/api/room/surprise'));
	expect(await read<{ song: unknown }>(pick)).toEqual({ song: null });
});

test("G-15: the door answers a library song's detail with the lists that hold it; any other id goes to the route", async () => {
	const at = (path: string) => answerLibrary(room('theo'), new URL(`http://127.0.0.1${path}`));
	const detail = await read<SongDetail>(at('/api/songs/bohemian'));
	expect(detail.song).toMatchObject({ id: 'bohemian', title: 'Bohemian Rhapsody', artist: 'Queen' });
	expect(detail.savedIn).toEqual(['pl-road']);
	// It can't be made tonight: 3 ready ones from the room's favourites, never itself.
	expect(detail.alternativesFrom).toBe('shelf');
	expect(detail.alternatives).toHaveLength(3);
	expect(detail.alternatives!.every((s) => s.state === 'ready' && s.id !== 'bohemian')).toBe(true);
	expect((await read<SongDetail>(at('/api/songs/valerie'))).alternatives).toBeUndefined();
	expect(at('/api/songs/nope')).toBeNull();
});

test("#3635: G-08's crate carries the prototype's plays, so its rows tag as the prototype's (Sung 3× and up)", () => {
	const tagged = (id: string) =>
		fixtureCratePage(room('arrive'), id)!
			.songs.filter((s) => (s.sung ?? 0) > 2)
			.map((s) => [s.id, s.sung]);
	expect(tagged('belters')).toEqual([
		['total-eclipse', 3],
		['wanna-dance', 4]
	]);
	expect(tagged('duets')).toEqual([['shallow', 3]]);
	expect(fixtureCratePage(room('arrive'), 'nope')).toBeNull();
});

test('G-11: a ready song not on stage, in the line or sung tonight, and not the one just shown', () => {
	const r = room('theo');
	const busy = new Set([r.snapshot.now?.songId, ...r.snapshot.turns.map((t) => t.songId), ...r.sungTonight]);
	const pick = fixtureSurprise('theo', r.snapshot, r.sungTonight, null)!;
	expect(pick.state).toBe('ready');
	expect(busy.has(pick.id)).toBe(false);
	expect(fixtureSurprise('theo', r.snapshot, r.sungTonight, pick.id)!.id).not.toBe(pick.id);
	// #4961: a seed naming a song that qualifies is the pick; one that doesn't (on stage, say) leaves the first.
	const a = room('arrive');
	expect(fixtureSurprise('arrive', a.snapshot, a.sungTonight, null, 'valerie')!.id).toBe('valerie');
	expect(fixtureSurprise('theo', r.snapshot, r.sungTonight, null, r.snapshot.now?.songId ?? null)!.id).toBe(pick.id);
});

test("#2881: the room's history never charts more weeks' plays than it says were sung", () => {
	for (const at of ['arrive', 'theo', 'late'] as const) {
		const h = fixtureHistory(at);
		expect(h.weeks).toHaveLength(12);
		expect(h.weeks.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(h.sung);
		expect(h.artists.length).toBeLessThanOrEqual(5);
	}
});

test("C-08: the room's screens are the living room TV in sync and the kitchen tablet 0.8 s behind", () => {
	expect(room('theo').snapshot.room.screens).toMatchObject([
		{ id: 'tv', name: 'Living room TV', main: true, shows: 'all', sync: 'ok' },
		{ id: 'kit', name: 'Kitchen tablet', main: false, shows: 'board', sync: 'behind', behindSec: 0.8 }
	]);
});
