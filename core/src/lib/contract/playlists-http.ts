// 03 D-08's playlist shapes on the wire. The item ops and Add all are ENC-API-041's.
import type { Song, SongState } from './state';

export interface PlaylistSummary {
	id: string;
	name: string;
	count: number;
	readyCount: number;
	updatedAt: string;
	/** The first 3 items' songs, in list order, for the art stack (G-12); [] for an empty list. */
	preview: Song[];
	/** Only on `GET …/playlists?songId=`: the item id of that song in this list (G-15). */
	containsItemId?: string;
}

export interface PlaylistItem {
	id: string;
	songId: string;
	addedAt: string;
	state: SongState;
	/** The song left the library: the row is struck through and only Remove is offered (G-13). */
	gone?: { title: string; artist: string };
}

export interface Playlist extends PlaylistSummary {
	items: PlaylistItem[];
	/** Omits any item with `gone`. */
	songs: Song[];
}

/** `PUT /api/me/playlists/{id}/items`, with `Idempotency-Key: <opId>`. `undo` is the token a previous reply carried. */
export type PlaylistItemOp =
	| { op: 'add'; songId: string }
	| { op: 'remove'; itemId: string }
	| { op: 'move'; itemId: string; toIndex: number }
	| { op: 'undo'; undo: string };

/** G-16's counts. The first five partition the list; Add all adds `ready + needPrep - dontFit` of them. */
export interface AddAllReport {
	ready: number;
	needPrep: number;
	/** With `needPrep`: whole minutes the longest of them takes to make (#5160). Absent while the box can't tell. */
	prepMin?: number;
	cantMake: number;
	already: number;
	dontFit: number;
	/** The turns `POST …/add-all` added. */
	added?: string[];
	/** `POST …/add-all`: your place in the line after it (D-25), null with none; the toast names it (#5456). */
	place?: number | null;
}
