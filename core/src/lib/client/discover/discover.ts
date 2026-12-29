// G-05 Discover: the pure parts (last call, which shelves show), so each
// rule is unit-tested once. The page reads the party store and hands these their inputs.
import { t } from '$lib/copy';
import type { CrateSummary, Phase, PlaylistSummary, Shelf, Song } from '$lib/contract';
import type { ShelfId } from '$lib/contract/shelves';

/** The load's `depends` key: a phase or featured-crate change refetches the lists (D-09, D-10). */
export const DISCOVER_LISTS = 'enc:discover-lists';

/** The page's HTTP lists, as its server load hands them over: null for a list that didn't load. */
export interface DiscoverLists {
	shelves: Shelf[] | null;
	crates: CrateSummary[] | null;
	playlists: PlaylistSummary[] | null;
}

/** What the heading shows, sent with the page so its first paint is its last (p22); the socket's room takes over once
 *  it is in. `surprise`: G-11's Surprise me, false when D-36 says fewer than 3 songs qualify. */
export interface DiscoverFirst {
	phase: Phase;
	surprise: boolean;
	/** Your name as the room's snapshot gives it, the avatar's chip's; null when the page doesn't know you. */
	you: string | null;
	/** Your first name, as the room's snapshot gives it; null when the page doesn't know you. */
	name: string | null;
}

/** G-05 §7: songs left tonight at last call, the one on stage counted (`app.js:375`). */
export const songsLeft = (lineLength: number, nowPlaying: boolean): number => lineLength + (nowPlaying ? 1 : 0);

/** G-05 §3.7: The room loves shows its first 8 on Discover (app.js:362); See all has the rest (D-10's 20). */
const SHOWN: Partial<Record<Shelf['id'], number>> = { 'room-loves': 8 };
export const shownSongs = (shelf: Shelf): Song[] => shelf.songs.slice(0, SHOWN[shelf.id] ?? shelf.songs.length);

/** What the page draws, in the server's order (G-05 §7): each song shelf, the crate tiles where the `crates` marker
 *  is and your playlists where `your-playlists` is (§3.10, before You sang last time). With no marker each goes after
 *  the song shelves. */
export type DiscoverBlock = { kind: 'shelf'; shelf: Shelf } | { kind: 'crates' } | { kind: 'playlists' };
/** `hidden`: AT-W-30, a shelf this phone turned off in Home shelves draws nothing, its crate or playlist tiles too. */
export function discoverBlocks(
	shelves: Shelf[],
	hasCrates: boolean,
	hasPlaylists = false,
	hidden: (id: ShelfId) => boolean = () => false
): DiscoverBlock[] {
	const crates = hasCrates && !hidden('crates');
	const lists = hasPlaylists && !hidden('your-playlists');
	const out: DiscoverBlock[] = [];
	for (const s of shelves) {
		if (hidden(s.id)) continue;
		if (s.songs.length > 0) out.push({ kind: 'shelf', shelf: s });
		else if (s.id === 'crates' && crates) out.push({ kind: 'crates' });
		else if (s.id === 'your-playlists' && lists) out.push({ kind: 'playlists' });
	}
	if (crates && !out.some((b) => b.kind === 'crates')) out.push({ kind: 'crates' });
	if (lists && !out.some((b) => b.kind === 'playlists')) out.push({ kind: 'playlists' });
	return out;
}

/** AT-W-30: Home shelves' list, in the r6 order. The crate shelves are the ones a host can feature on every phone. */
export const HOME_SHELVES = [
	'featured-crate',
	'room-loves',
	'ready-tonight',
	'you-sang-last-time',
	'sung-tonight',
	'your-playlists',
	'crates'
] as const satisfies readonly ShelfId[];
export const isShelfId = (v: unknown): v is ShelfId => (HOME_SHELVES as readonly unknown[]).includes(v);
export const featurable = (id: ShelfId): boolean => id === 'featured-crate' || id === 'crates';
/** A shelf's name where it has none of its own (Home shelves, a shelf's options page). */
export function shelfTitleOf(id: ShelfId): string {
	if (id === 'featured-crate') return t.room.crates.featured;
	if (id === 'crates') return t.discover.moreCratesNone;
	if (id === 'your-playlists') return t.playlist.list.title;
	return (t.shelf as Partial<Record<ShelfId, { title: string }>>)[id]?.title ?? id;
}

/** The crate the lead shelf shows, as the server picks it (the featured crate, else the room phase's first crate),
 *  and only when its name is the shelf's title: the browse list leaves out a crate under 3 ready songs. */
export function leadCrateOf(shelf: Shelf, crates: CrateSummary[], phase: Phase): CrateSummary | undefined {
	const crate = crates.find((c) => c.featured) ?? crates.find((c) => c.phase === phase);
	return crate?.name === shelf.title ? crate : undefined;
}

/** The lead shelf's crate, when the lead shelf shows (it has songs). */
export function leadOf(lists: DiscoverLists, phase: Phase): CrateSummary | undefined {
	const shelf = lists.shelves?.find((s) => s.id === 'featured-crate' && s.songs.length > 0);
	return shelf ? leadCrateOf(shelf, lists.crates ?? [], phase) : undefined;
}

/** "More crates" leaves out the crate already leading Discover; with nothing left the row goes.
 *  shortcut: the default on a pending design answer, until EncoreUI rules. */
export const moreCratesOf = (crates: CrateSummary[], lead: CrateSummary | undefined): CrateSummary[] =>
	lead ? crates.filter((c) => c.id !== lead.id) : crates;

/** The first name of the one person who made every listed crate; undefined when several did, or none is known. */
export function onlyMaker(crates: CrateSummary[], nameOf: (id: string) => string | undefined): string | undefined {
	const makers = new Set(crates.map((c) => c.by?.singerId));
	const [only] = makers;
	return makers.size === 1 && only ? nameOf(only) : undefined;
}

/** "More crates from Alex" when one person made every listed crate, else "More crates" (DL-00-32). */
export function moreCratesTitle(crates: CrateSummary[], nameOf: (id: string) => string | undefined): string {
	const name = onlyMaker(crates, nameOf);
	return name ? t.discover.moreCrates(name) : t.discover.moreCratesNone;
}
