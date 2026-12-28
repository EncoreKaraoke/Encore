// 03 D-36's song search, song detail and Surprise on the wire. All three answer `Song` (D-01), so a result renders
// with the same song card and is added with `line.add`.
import type { Song } from './state';

/** @knipignore The client half of D-36: G-06 Search (#1983) is the first to import it. */
export type SearchPart = 'library' | 'online';

/** Empty or absent `q`: the door's two chip rows. `part` is ignored. */
export interface SearchSuggestions {
	part: 'suggest';
	/** This person's last settled queries, newest first, at most 6. */
	recent: string[];
	/** Queries used by at least 2 people in this room tonight, most used first, at most 6. */
	tonight: string[];
}

/** `part=library`: the box's own library. Always fast (no network). */
export interface SearchLibraryResult {
	part: 'library';
	/** The trimmed query the server matched. */
	q: string;
	/** `ready` first (most played first), then `prep` and `held`. */
	ready: Song[];
	/** `cant` songs, including ones that failed tonight (D-11). */
	cant: Song[];
	/** Matches before `limit`. */
	total: number;
}

/** `part=online`: the room's online sources (D-15 `ModelProfile.fetch.source`). */
export interface SearchOnlineResult {
	part: 'online';
	q: string;
	/** Materialised as media rows with state `prep`; at most 3 versions per title, karaoke first. */
	online: Song[];
	/** More hits existed than `limit`. */
	clipped: boolean;
	/** NEW-04: the opaque `cursor` for the next page; absent when there is none. */
	next?: string;
}

/** @knipignore As `SearchPart`: G-06 Search (#1983) reads it. */
export type SearchResult = SearchSuggestions | SearchLibraryResult | SearchOnlineResult;

export interface SongDetail {
	song: Song;
	/** The caller's playlist ids that hold this song (D-08); [] when none. */
	savedIn: string[];
	/** Exactly 3 `ready` songs, only when `song.state === 'cant'`. */
	alternatives?: Song[];
	/** `crate`: the same crate as the asked song; `shelf`: the room-loves shelf (D-10). */
	alternativesFrom?: 'crate' | 'shelf';
	/** ENC-NGSR-005: the artist Go to the artist opens, the confirmed one first (`libraryArtist`); absent with none. */
	artist?: string;
}

/** ENC-NGSR-005: an artist's songs in the library, ready ones first. */
export interface ArtistSongs {
	artist: string;
	songs: Song[];
}
