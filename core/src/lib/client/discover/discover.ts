// G-05 Discover: the pure parts (the status line, last call, which shelves show, the server's songs as views), so each
// rule is unit-tested once. The page reads the party store and hands these their inputs.
import { t } from '$lib/copy';
import type { CrateSummary, PlaylistSummary, Shelf, Song } from '$lib/contract';
import type { SongView } from '$lib/party/types';

/** The page's HTTP lists, as its server load hands them over: null for a list that didn't load. */
export interface DiscoverLists {
	shelves: Shelf[] | null;
	crates: CrateSummary[] | null;
	playlists: PlaylistSummary[] | null;
}

/** G-05 §8 `discover.status`: "8 here · Theo is singing", "you're" on your own song, both names for a duet. */
export function statusLine(p: {
	here: number;
	singers: { id: string; firstName: string }[];
	meId: string | null;
}): string {
	const [a, b] = p.singers;
	if (!a) return t.discover.statusIdle(p.here);
	const mine = p.singers.some((s) => s.id === p.meId);
	const who = mine
		? t.discover.whoYou
		: b
			? t.discover.whoTwo(a.firstName, b.firstName)
			: t.discover.whoOne(a.firstName);
	return t.discover.status(p.here, who);
}

/** G-05 §7: songs left tonight at last call, the one on stage counted (`app.js:375`). */
export const songsLeft = (lineLength: number, nowPlaying: boolean): number => lineLength + (nowPlaying ? 1 : 0);

/** The server's song as the card's view. The sign colours turn along the shelf, as the prototype's tiles do. */
const SIGNS: SongView['signColour'][] = ['pink', 'cyan', 'orange', 'lilac'];
export const songViewOf = (s: Song, i: number): SongView => ({
	id: s.id,
	title: s.title,
	artist: s.artist,
	...(s.year !== undefined ? { year: s.year } : {}),
	durationSec: s.durationSec,
	state: s.state,
	duet: s.duet,
	signColour: SIGNS[i % SIGNS.length]!,
	tags: []
});

/** G-05 §5 First-time guest: no playlists and no previous night, so neither rail shows and the hint does. */
export const isFirstTimer = (lists: DiscoverLists): boolean =>
	(lists.playlists?.length ?? 0) === 0 && !lists.shelves?.some((s) => s.id === 'you-sang-last-time');

/** The song shelves, in the server's order (its order is the render order, G-05 §7). The order markers `crates` and
 *  `your-playlists` carry no songs; the page draws their rails from the crate and playlist lists. */
export const songShelves = (shelves: Shelf[]): Shelf[] => shelves.filter((s) => s.songs.length > 0);

/** "More crates from Alex" when one person made every listed crate, else "More crates" (DL-00-32). */
export function moreCratesTitle(crates: CrateSummary[], nameOf: (id: string) => string | undefined): string {
	const makers = new Set(crates.map((c) => c.by?.singerId));
	const [only] = makers;
	const name = makers.size === 1 && only ? nameOf(only) : undefined;
	return name ? t.discover.moreCrates(name) : t.discover.moreCratesNone;
}
