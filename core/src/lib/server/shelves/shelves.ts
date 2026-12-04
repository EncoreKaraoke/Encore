// D-10 history shelves (G-05) and their See-all pages (G-07). Pure: the caller hands in the lists and the library.
// shortcut: the crate and playlist shelves (featured-crate, crates, your-playlists) arrive with D-08 and D-09, which
// add their tables; until then Discover's song shelves are these four, in the prototype's order.
import {
	isPlayable,
	SHELF_PAGE_SIZE,
	type Media,
	type SeeAllShelfId,
	type Shelf,
	type ShelfPage,
	type Song
} from '../../contract';
import { songOf } from '../realtime/room-snapshot';

export const ROOM_LOVES_WINDOW_MS = 90 * 86_400_000;
/** A Discover shelf shows at most this many; See all has the rest. */
export const SHELF_MAX = 20;
/** Sung tonight shows once three songs are sung (the prototype's `st.sungTonight.length >= 3`). */
export const SUNG_TONIGHT_MIN = 3;

export interface ShelfSource {
	/** Media ids, in each shelf's order. */
	roomLoves: () => string[];
	sungTonight: () => string[];
	/** Empty for a caller with no kept person. */
	lastTime: () => string[];
	/** The library as guests may add from it: no song being deleted. */
	library: () => Media[];
	plays: () => Map<string, number>;
}

/** A shelf's whole list, as songs still in the library. A song may be on several shelves: no dedupe (D-10). */
export function listFor(src: ShelfSource, id: SeeAllShelfId): Song[] {
	const library = src.library();
	if (id === 'ready-tonight') {
		const plays = src.plays();
		return library
			.filter(isPlayable)
			.sort((a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0) || a.title.localeCompare(b.title))
			.map(songOf);
	}
	const byId = new Map(library.map((m) => [m.id, m]));
	const ids = id === 'room-loves' ? src.roomLoves() : id === 'sung-tonight' ? src.sungTonight() : src.lastTime();
	return ids.flatMap((mediaId) => {
		const m = byId.get(mediaId);
		return m ? [songOf(m)] : [];
	});
}

const shelf = (id: SeeAllShelfId, songs: Song[], caption = false): Shelf => ({
	id,
	title: `shelf.${id}.title`,
	...(caption ? { caption: `shelf.${id}.caption` } : {}),
	songs: songs.slice(0, SHELF_MAX),
	seeAll: true
});

/** Discover's shelves in the order it renders them. An empty shelf is not sent; Ready tonight only stands in when
 *  there is no other song shelf. */
export function shelvesFor(src: ShelfSource): Shelf[] {
	const out: Shelf[] = [];
	const loves = listFor(src, 'room-loves');
	if (loves.length) out.push(shelf('room-loves', loves, true));
	const tonight = listFor(src, 'sung-tonight');
	if (tonight.length >= SUNG_TONIGHT_MIN) out.push(shelf('sung-tonight', tonight));
	const last = listFor(src, 'you-sang-last-time');
	if (last.length) out.push(shelf('you-sang-last-time', last));
	if (out.length === 0) {
		const ready = listFor(src, 'ready-tonight');
		if (ready.length) out.push(shelf('ready-tonight', ready));
	}
	return out;
}

/** One See-all page of 50. `cursor` is the offset the previous page's `next` gave; `f` is only ever `ready`. */
export function pageFor(
	src: ShelfSource,
	id: SeeAllShelfId,
	cursor: string | null,
	f: string | null
): ShelfPage | 'bad_request' {
	if (f !== null && f !== 'ready') return 'bad_request';
	const from = cursor === null ? 0 : /^\d{1,9}$/.test(cursor) ? Number(cursor) : -1;
	if (from < 0) return 'bad_request';
	const all = listFor(src, id);
	const shown = f === 'ready' ? all.filter((s) => s.state === 'ready') : all;
	const songs = shown.slice(from, from + SHELF_PAGE_SIZE);
	const end = from + songs.length;
	return {
		shelf: id,
		title: `shelf.${id}.title`,
		songs,
		total: all.length,
		readyCount: all.filter((s) => s.state === 'ready').length,
		...(end < shown.length ? { next: String(end) } : {})
	};
}
