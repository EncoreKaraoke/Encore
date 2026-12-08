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

/** The shelves G-07 has a See-all page for; the others' See all goes to their crate or playlist pages. */
export const SEE_ALL_SHELVES = ['room-loves', 'sung-tonight', 'you-sang-last-time', 'ready-tonight'] as const;
export type SeeAllShelfId = (typeof SEE_ALL_SHELVES)[number];

export const SHELF_PAGE_SIZE = 50;
