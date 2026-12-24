// D-36: song search (library and online), song detail and Surprise, for one joined caller. See docs/SERVER.md#song-search.

import type { EncoreApp } from '../app';
import {
	isPlayable,
	type ArtistSongs,
	type Media,
	type SearchLibraryResult,
	type SearchOnlineResult,
	type SearchSuggestions,
	type Song,
	type SongDetail
} from '../../contract';

import type { HistoryOwner } from '../nights/repository';
import { matchesQuery } from '../media/readiness';
import { encodeCursor, originKey, searchOnline, type OnlineCursor, type OnlineDeps } from '../media/online-search';
import { songOf, withRange } from './song-of';
import { secretMediaFor } from '../realtime';
import { heldWithoutMaker } from './held';
import { ROOM_LOVES_WINDOW_MS } from '../shelves/shelves';
import { failedTonight } from './failed-tonight';
import { coverUrlOf, withArt } from './art';
import { libraryArtist } from '../../library-browse';

export const Q_MAX = 100;
export const LIMIT_MAX = 50;
/** `part=online` needs this many characters; the client does not send fewer. */
export const ONLINE_MIN = 3;
/** Surprise answers only from this many qualifying songs ("library too small"). */
export const SURPRISE_MIN = 3;
/** At most this many versions of one title in the online list. */
const VERSIONS_PER_TITLE = 3;
/** shortcut: "tonight" for the room's chips is the last 6 hours (the nights' gap); read the night once D-39 marks it. */
const TONIGHT_MS = 6 * 3_600_000;

/** What search, song detail and Surprise read of the app (#5430). */
export type CatalogDeps = Pick<
	EncoreApp,
	| 'activeRoomId'
	| 'bans'
	| 'crates'
	| 'jobs'
	| 'mediaById'
	| 'nights'
	| 'now'
	| 'pendingDeletes'
	| 'playFailures'
	| 'playLog'
	| 'playlists'
	| 'searchLog'
	| 'state'
	| 'workerHub'
>;

export interface Caller {
	singerId: string;
	owner: HistoryOwner;
}

/** The library as guests may add from it: no song being deleted. */
const library = (app: CatalogDeps): Media[] => [...app.mediaById.values()].filter((m) => !app.pendingDeletes.has(m.id));

/** The songs only someone else's hidden Surprise turn names (#1463), which `viewer` must not see by their own id:
 *  `/api/library`'s rule, for search, song detail and the shelves too (#4084). No viewer (an admin) sees none. */
const secretsFor = (app: CatalogDeps, viewer: string | undefined): Set<string> =>
	secretMediaFor(app.state.entries, viewer);

/** The library as `viewer` may see it: no song being deleted, none of another singer's Surprise songs. */
export function libraryFor(app: CatalogDeps, viewer: string | undefined): Media[] {
	const secret = secretsFor(app, viewer);
	return library(app).filter((m) => !secret.has(m.id));
}

/** A song as the room sees it now: still to be made is `held` while nothing can make it (D-12), and a banned one says
 *  so (D-49), in its place: only the phone decides what to draw. */
export function songIn(app: CatalogDeps, m: Media): Song {
	// A song whose making failed can't be made (D-11): Search lists it apart, and its Add says so.
	const s = songOf(m, () => failedTonight(app, m.id));
	const song = heldWithoutMaker(s, app.workerHub.canMake());
	const shame = app.bans?.shameOf(m);
	const drawn = withArt(m, song);
	const timed = song.state === 'prep' ? withMakeMin(app, m, drawn) : drawn;
	return shame ? { ...timed, banned: true, shame } : timed;
}

/** #5160: whole minutes the box takes to make `m`, as `/api/search`'s `make` reckons it (the make alone, not the wait
 *  behind other songs); null while it can't tell. */
export function makeMinOf(app: Pick<EncoreApp, 'workerHub'>, m: Media): number | null {
	const rate = app.workerHub.makeSecPerAudioSec(m.source === 'local' ? 'local' : 'youtube');
	return rate == null || !m.durationSec ? null : Math.max(1, Math.round((rate * m.durationSec) / 60));
}

function withMakeMin(app: CatalogDeps, m: Media, s: Song): Song {
	const makeMin = makeMinOf(app, m);
	return makeMin === null ? s : { ...s, makeMin };
}

/** `GET /api/songs/{mediaId}/cover`: the stored cover URL of a song this caller may see. Null for no such song (as
 *  song detail, #4084), undefined for a song with no cover the box will fetch. */
export function coverOf(app: CatalogDeps, caller: Caller, mediaId: string): string | undefined | null {
	const m = app.mediaById.get(mediaId);
	if (!m || app.pendingDeletes.has(m.id) || secretsFor(app, caller.singerId).has(m.id)) return null;
	return coverUrlOf(m);
}

/** `part=library`: every word of `q` in the title or artist (`matchesQuery`), `ready` first by plays.
 *  `viewer` is the caller's singer; a song only another singer's Surprise names is left out (#4084). */
export function searchLibrary(app: CatalogDeps, q: string, limit: number, viewer?: string): SearchLibraryResult {
	const plays = new Map(app.playLog.topSongs(Number.MAX_SAFE_INTEGER).map((p) => [p.mediaId, p.plays]));
	const hits = libraryFor(app, viewer)
		.filter((m) => matchesQuery(m, q))
		.map((m) => {
			const sung = plays.get(m.id);
			return { m, song: sung ? { ...songIn(app, m), sung } : songIn(app, m) };
		});
	// shortcut: the query `duets` matches duet songs, which none is until lyrics carry parts (`songOf`).
	const rank = (s: Song) => (s.state === 'ready' ? 0 : 1);
	const playable = hits
		.filter((h) => h.song.state !== 'cant')
		.sort(
			(a, b) =>
				rank(a.song) - rank(b.song) ||
				(plays.get(b.m.id) ?? 0) - (plays.get(a.m.id) ?? 0) ||
				a.m.title.localeCompare(b.m.title)
		);
	const cant = hits.filter((h) => h.song.state === 'cant');
	return {
		part: 'library',
		q,
		ready: playable.slice(0, limit).map((h) => h.song),
		cant: cant.slice(0, limit).map((h) => h.song),
		total: hits.length
	};
}

/** ENC-NGSR-005: every song by `artist` (as `libraryArtist` reads it) that `viewer` may see, ready ones first, then by
 *  plays and title as the library part orders. Null for an artist with no song here. */
export function artistSongs(app: CatalogDeps, artist: string, viewer: string): ArtistSongs | null {
	const plays = new Map(app.playLog.topSongs(Number.MAX_SAFE_INTEGER).map((p) => [p.mediaId, p.plays]));
	const rank = (s: Song) => (s.state === 'ready' ? 0 : s.state === 'cant' ? 2 : 1);
	const songs = libraryFor(app, viewer)
		.filter((m) => libraryArtist(m) === artist)
		.map((m) => {
			const sung = plays.get(m.id);
			return sung ? { ...songIn(app, m), sung } : songIn(app, m);
		})
		.sort((a, b) => rank(a) - rank(b) || (b.sung ?? 0) - (a.sung ?? 0) || a.title.localeCompare(b.title));
	return songs.length ? { artist, songs } : null;
}

/** `part=online`: the room's sources, each hit materialised as a media row. A hit the library part already lists
 *  (it matches `q` there) is left out, so no song shows twice, and so is another singer's Surprise song, which the
 *  library part hides (#4084). Null when no source could be reached. */
export async function searchOnlineSongs(
	app: CatalogDeps & OnlineDeps,
	q: string,
	limit: number,
	viewer?: string,
	cursor?: OnlineCursor
): Promise<SearchOnlineResult | null> {
	const before = new Set(
		library(app)
			.filter((m) => matchesQuery(m, q))
			.map((m) => m.id)
	);
	const { media, reached, next } = await searchOnline(app, q, null, cursor);
	if (!reached) return null;
	// Read after the await: a Surprise queued while the sources answered is hidden too.
	const secret = secretsFor(app, viewer);
	// Two sources returning one video are one row already; keep it once.
	const fresh = [...new Map(media.map((m) => [m.id, m])).values()].filter(
		(m) => !before.has(m.id) && !secret.has(m.id) && !app.pendingDeletes.has(m.id)
	);
	// At most 3 versions of one title, a karaoke one first; titles keep the sources' order of first appearance.
	// One title whatever the upload calls its version: "Halo (Karaoke Version)" and "Halo [Live]" are both "halo".
	const titleOf = (m: Media) =>
		(m.titleCanonical ?? m.title)
			.toLowerCase()
			.replace(/[([].*?[)\]]/g, '')
			.replace(/\b(karaoke|instrumental)( version)?\b/g, '')
			.replace(/\s+/g, ' ')
			.trim();
	const karaoke = (m: Media) => (/karaoke|instrumental/i.test(m.title) ? 0 : 1);
	const groups = new Map<string, Media[]>();
	for (const m of fresh) groups.set(titleOf(m), [...(groups.get(titleOf(m)) ?? []), m]);
	const kept = [...groups.values()].flatMap((g) =>
		[...g].sort((a, b) => karaoke(a) - karaoke(b)).slice(0, VERSIONS_PER_TITLE)
	);
	// shortcut: the 3-versions cap and the cross-source dedupe hold within one page, not across pages; carry the ids
	// sent in the cursor if a later page repeats one in practice.
	const online = kept.slice(0, limit).map((m) => songIn(app, m));
	return { part: 'online', q, online, clipped: kept.length > limit, ...(next ? { next: encodeCursor(next) } : {}) };
}

/** Empty `q`: this person's recent queries and the room's shared ones tonight. */
export function suggestions(app: CatalogDeps, caller: Caller): SearchSuggestions {
	return {
		part: 'suggest',
		recent: app.searchLog.recent(caller.owner),
		tonight: app.searchLog.tonight(app.activeRoomId, app.now() - TONIGHT_MS)
	};
}

/** The media ids of everything in the line (queued, held, on stage), and the caller's own among them. */
function lineOf(app: CatalogDeps, singerId: string): { line: Set<string>; mine: Set<string> } {
	const live = app.state.entries.filter((e) => e.status !== 'done' && e.status !== 'failed');
	return {
		line: new Set(live.map((e) => e.mediaId)),
		mine: new Set(live.filter((e) => e.singerId === singerId).map((e) => e.mediaId))
	};
}

/** `GET /api/songs/{mediaId}`: the song whatever its state, the caller's playlists holding it, and for a song that
 *  can't be made three ready ones to pick instead. Null for no such song, and for another singer's Surprise song,
 *  which is no song to this caller (#4084). */
export function songDetail(app: CatalogDeps, caller: Caller, mediaId: string): SongDetail | null {
	const m = app.mediaById.get(mediaId);
	const secret = secretsFor(app, caller.singerId);
	if (!m || app.pendingDeletes.has(m.id) || secret.has(m.id)) return null;
	// The song and its alternatives carry `sung`, as search results do (G-10's "Sung 6× here").
	const withSung = (o: Media): Song => {
		const sung = app.playLog.playsOf(o.id);
		return sung ? { ...songIn(app, o), sung } : songIn(app, o);
	};
	const artist = libraryArtist(m);
	const song = withRange(m, withSung(m));
	const lists = app.playlists.listFor(caller.owner);
	const origin = originKey(m.source, m.sourceRef);
	const savedIn = [
		...new Set(
			app.playlists
				.itemsOf(lists.map((l) => l.id))
				.filter((i) => originKey(i.mediaRefSource, i.mediaRef) === origin)
				.map((i) => i.playlistId)
		)
	];
	const base: SongDetail = artist ? { song, savedIn, artist } : { song, savedIn };
	if (song.state !== 'cant') return base;
	const { mine } = lineOf(app, caller.singerId);
	const pickable = (id: string) => {
		const o = app.mediaById.get(id);
		return (
			!!o &&
			id !== m.id &&
			!mine.has(id) &&
			!secret.has(id) &&
			!app.pendingDeletes.has(id) &&
			songIn(app, o).state === 'ready'
		);
	};
	const sameCrate = app.crates
		.list(app.activeRoomId)
		.map((c) => app.crates.itemsOf([c.id]).map((i) => i.mediaId))
		.find((ids) => ids.includes(m.id));
	const fromCrate = (sameCrate ?? []).filter(pickable);
	const fromShelf = app.nights.roomFavourites(app.activeRoomId, app.now() - ROOM_LOVES_WINDOW_MS).filter(pickable);
	const [ids, from] = fromCrate.length >= 3 ? [fromCrate, 'crate' as const] : [fromShelf, 'shelf' as const];
	if (ids.length < 3) return base;
	return {
		...base,
		alternatives: ids.slice(0, 3).map((id) => withSung(app.mediaById.get(id)!)),
		alternativesFrom: from
	};
}

/** `GET /api/room/surprise`: one ready song, uniformly at random, that is not on stage, not in the line, not sung
 *  tonight, not banned (D-49) and not `not`. Null when fewer than 3 qualify. */
export function surprise(app: CatalogDeps, caller: Caller, not: string | null, random: () => number): Song | null {
	const { line } = lineOf(app, caller.singerId);
	const night = app.nights.currentNight(app.activeRoomId, app.now());
	const sung = new Set(night ? app.nights.nightSongs(night) : []);
	const pool = library(app).filter(
		(m) =>
			isPlayable(m) &&
			!line.has(m.id) &&
			!sung.has(m.id) &&
			m.id !== not &&
			!app.bans?.shameOf(m) &&
			songIn(app, m).state === 'ready'
	);
	if (pool.length < SURPRISE_MIN) return null;
	const m = pool[Math.floor(random() * pool.length)]!;
	// With its `sung`, as search results carry it (G-11's "Sung 6× here").
	const plays = app.playLog.playsOf(m.id);
	return plays ? { ...songIn(app, m), sung: plays } : songIn(app, m);
}
