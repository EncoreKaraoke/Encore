// D-10 history shelves (G-05 Discover, G-07 See all). Types only.

import type { Song } from './state';

export type ShelfId =
	| 'featured-crate'
	| 'your-playlists'
	| 'crates'
	| 'room-loves'
	| 'sung-tonight'
	| 'you-sang-last-time'
	| 'ready-tonight';

/** One Discover shelf. `title` and `caption` are copy keys (`shelf.<id>.title`, `shelf.<id>.caption`). */
export interface Shelf {
	id: ShelfId;
	title: string;
	caption?: string;
	songs: Song[] /* up to 20; a history shelf is omitted below 3 (DL-BLD-54) */;
	seeAll: boolean;
}

/** A See-all page. `total` and `readyCount` count the full list, not the page, for the chips. */
export interface ShelfPage {
	shelf: ShelfId;
	title: string;
	songs: Song[];
	total: number;
	readyCount: number;
	next?: string;
}

/** #2881 `GET /api/room/history`: the room's songs sung, all time, from the singer-free play log. `weeks` is 12 weeks
 *  oldest first, the last ending now; `artists` at most 5, most sung first. */
export interface RoomHistory {
	sung: number;
	weeks: number[];
	artists: { name: string; sings: number }[];
}
/** Below this many plays all time, The room loves' See all draws no history head. */
export const HISTORY_MIN = 3;

/** The shelves G-07 has a See-all page for; the others' See all goes to their crate or playlist pages. */
export const SEE_ALL_SHELVES = ['room-loves', 'sung-tonight', 'you-sang-last-time', 'ready-tonight'] as const;
export type SeeAllShelfId = (typeof SEE_ALL_SHELVES)[number];
/** The built-in shelves: the ones with a See-all page, and the ones a room can feature (#6231). */
export const isSeeAllShelf = (v: unknown): v is SeeAllShelfId => (SEE_ALL_SHELVES as readonly unknown[]).includes(v);

export const SHELF_PAGE_SIZE = 50;
