// G-12, G-13, G-15, C-12, C-13, G-09 (#3021): a fixture room's playlists and crates, the prototype's own (client/data.js
// `playlists`, shared/party.js `crates`), each song in its state at the room's moment (tests/fixtures/party/lists/
// catalogue.json). Only the fixture door (fixture-route.ts, a fixture build's module alone) answers with these, and only
// for its own loopback traffic while a room is served; every other request reads the database as before.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
	AddAllReport,
	Crate,
	CrateSummary,
	Phase,
	Playlist,
	PlaylistItem,
	PlaylistSummary,
	Song,
	SongState
} from '$lib/contract';
import { signColourOf } from '$lib/contract';
import { allCrates, cratesFor } from '$lib/server/crates/service';
import type { FixtureRoom } from './fixtures';

interface Catalogue {
	songs: Record<string, Omit<Song, 'id' | 'state' | 'hasGuide'>>;
	states: Record<string, Record<string, SongState>>;
	crates: { id: string; name: string; phase: Phase | null; songs: string[] }[];
}

let read: Catalogue | null = null;
const catalogue = (): Catalogue =>
	(read ??= JSON.parse(
		readFileSync(join(process.cwd(), 'tests', 'fixtures', 'party', 'lists', 'catalogue.json'), 'utf8')
	) as Catalogue);

let signs: Map<string, string> | null = null;
/** Each library song's sign colour (tests/fixtures/party/library.json, party.js's). */
const colours = (): Map<string, string> =>
	(signs ??= new Map(
		(
			JSON.parse(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'party', 'library.json'), 'utf8')) as {
				songs: { id: string; signColour: string }[];
			}
		).songs.map((s) => [s.id, s.signColour])
	));

/** client/data.js `playlists`, newest change first, as the route answers. */
const PLAYLISTS = [
	{
		id: 'pl-road',
		name: 'Road trip',
		songs: ['africa', 'dont-stop', 'wonderwall', 'mr-brightside', 'shake-it-off', 'bohemian']
	},
	{ id: 'pl-shower', name: 'Shower songs', songs: ['valerie', 'back-to-black', 'torn', 'rolling-deep'] },
	{ id: 'pl-maybe', name: 'Maybe one day', songs: ['purple-rain', 'hallelujah', 'zombie'] }
] as const;
type FixtureList = { id: string; name: string; songs: readonly string[] };

/** G-13's empty new list (`playlist-empty`): G-14 Create with "Go-tos", put first as app.js `plCreate` does. */
const NEW_LIST: FixtureList = { id: 'pl-new', name: 'Go-tos', songs: [] };
const listsOf = (room: FixtureRoom): readonly FixtureList[] =>
	room.noLists ? [] : room.newList ? [NEW_LIST, ...PLAYLISTS] : PLAYLISTS;

/** The night before party.js's first moment: each list changed an hour before the one above it, items a minute apart. */
const CHANGED = Date.parse('2026-12-05T18:00:00.000Z');
const HOUR = 3_600_000;
const MINUTE = 60_000;

/** The song as the room sees it: the moment's own entry when the room carries it (a state may have changed it),
 *  otherwise party.js's song in its state at that moment. */
function songAt(room: FixtureRoom, id: string): Song {
	const c = catalogue();
	const own = room.snapshot.songs.find((s) => s.id === id);
	const state = own?.state ?? c.states[room.at]?.[id] ?? 'ready';
	const { title, artist, year, durationSec, duet } = c.songs[id]!;
	// party.js's sign colour, as the prototype draws the art: the parity pairs diff against its frame (#3960).
	const signColour = (colours().get(id) as Song['signColour'] | undefined) ?? signColourOf(id);
	return { id, title, artist, year, durationSec, state, duet, hasGuide: false, signColour };
}

function playlistAt(room: FixtureRoom, list: FixtureList): Playlist {
	const songs = list.songs.map((id) => songAt(room, id));
	// The new list changed last, an hour after Road trip.
	const updated = CHANGED - (PLAYLISTS as readonly FixtureList[]).indexOf(list) * HOUR;
	const items: PlaylistItem[] = songs.map((s, k) => ({
		id: `${list.id}-${k + 1}`,
		songId: s.id,
		addedAt: new Date(updated - (songs.length - k) * MINUTE).toISOString(),
		state: s.state
	}));
	return {
		id: list.id,
		name: list.name,
		count: items.length,
		readyCount: songs.filter((s) => s.state === 'ready').length,
		updatedAt: new Date(updated).toISOString(),
		preview: songs.slice(0, 3),
		items,
		songs
	};
}

/** `GET /api/me/playlists?songId=`: the summaries, each with that song's item id when the list holds it (G-15). */
export function fixturePlaylists(room: FixtureRoom, songId: string | null): PlaylistSummary[] {
	return listsOf(room).map((list) => {
		const { items, songs: _songs, ...summary } = playlistAt(room, list);
		const hit = songId === null ? undefined : items.find((it) => it.songId === songId);
		return hit ? { ...summary, containsItemId: hit.id } : summary;
	});
}

/** One playlist, or null for an id that isn't one of them (the route's 404). */
export function fixturePlaylist(room: FixtureRoom, id: string): Playlist | null {
	const list = listsOf(room).find((p) => p.id === id);
	return list ? playlistAt(room, list) : null;
}

/** `POST /api/me/playlists/{id}/add-all/preview` (G-16), counted as the prototype's sheet counts (app.js `OV.addall`):
 *  can't be made, then already in this phone's songs, then needs prep, else ready. Nothing goes over the limit there.
 *  Null for an id that isn't one of them (the route's 404). */
export function fixtureAddAllPreview(room: FixtureRoom, id: string): AddAllReport | null {
	const list = fixturePlaylist(room, id);
	if (!list) return null;
	const mine = new Set(room.snapshot.turns.filter((t) => t.mine).map((t) => t.songId));
	const report: AddAllReport = { ready: 0, needPrep: 0, cantMake: 0, already: 0, dontFit: 0 };
	for (const s of list.songs) {
		if (s.state === 'cant') report.cantMake++;
		else if (mine.has(s.id)) report.already++;
		else if (s.state === 'prep') report.needPrep++;
		else report.ready++;
	}
	return report;
}

/** The host's crates, in party.js's order, none featured (as the prototype's C-12) unless `crate-thin-featured` says
 *  so. Alex made them all. */
function cratesAt(room: FixtureRoom): Crate[] {
	return (room.noCrates ? [] : catalogue().crates).map((c, order) => {
		const duets = c.id === 'duets' ? room.duets : undefined;
		const ids = duets === 'no-songs' ? [] : duets === 'thin-featured' ? c.songs.slice(0, 2) : c.songs;
		const songs = ids.map((id) => songAt(room, id));
		return {
			id: c.id,
			name: c.name,
			phase: c.phase,
			hidden: false,
			order,
			count: songs.length,
			readyCount: songs.filter((s) => s.state !== 'cant').length,
			readyNow: songs.filter((s) => s.state === 'ready').length,
			featured: duets === 'thin-featured',
			by: { singerId: 'alex' },
			items: songs.map((s, position) => ({ id: `${c.id}-${position + 1}`, songId: s.id, position })),
			songs
		};
	});
}

const summaryOf = ({ items: _items, songs: _songs, ...summary }: Crate): CrateSummary => summary;

/** `GET /api/room/crates`, as the route reads its query; null for a `for=` it refuses (its 400). */
export function fixtureCrates(room: FixtureRoom, query: URLSearchParams): CrateSummary[] | null {
	const all = cratesAt(room).map(summaryOf);
	if (query.get('all') === '1') return allCrates(all);
	const mode = query.get('for') ?? 'browse';
	if (mode !== 'browse' && mode !== 'feature') return null;
	return cratesFor(all, mode, true);
}

/** One crate, or null for an id that isn't one of them (the route's 404). */
export const fixtureCrate = (room: FixtureRoom, id: string): Crate | null =>
	cratesAt(room).find((c) => c.id === id) ?? null;

/** The reads this answers: a list, or one by id. Every write, and each list's sub-routes, go to the routes. */
const LIST_PATH = /^\/api\/(me\/playlists|room\/crates)(?:\/([^/]+))?$/;

export function fixtureListsPath(pathname: string): { kind: 'playlists' | 'crates'; id: string | null } | null {
	const m = LIST_PATH.exec(pathname);
	if (!m) return null;
	const kind = m[1] === 'me/playlists' ? 'playlists' : 'crates';
	if (m[2] === undefined) return { kind, id: null };
	if (kind === 'crates' && m[2] === 'suggestions') return null;
	// A malformed escape is just an id that isn't one of these (a 404), never a thrown error.
	try {
		return { kind, id: decodeURIComponent(m[2]) };
	} catch {
		return { kind, id: m[2] };
	}
}
