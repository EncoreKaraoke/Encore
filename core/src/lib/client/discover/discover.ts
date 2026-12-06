// G-05 Discover: the pure parts (the status line, last call, which shelves show, the server's songs as views), so each
// rule is unit-tested once. The page reads the party store and hands these their inputs.
import { t } from '$lib/copy';
import type { CrateSummary, Phase, PlaylistSummary, Shelf, Song } from '$lib/contract';
import type { SongView } from '$lib/party/types';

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
	/** Your first name, as the room's snapshot gives it; null when the page doesn't know you. */
	name: string | null;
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

/** G-05 §3.7: The room loves shows its first 8 on Discover (app.js:362); See all has the rest (D-10's 20). */
const SHOWN: Partial<Record<Shelf['id'], number>> = { 'room-loves': 8 };
export const shownSongs = (shelf: Shelf): Song[] => shelf.songs.slice(0, SHOWN[shelf.id] ?? shelf.songs.length);

/** G-05 §5 First-time guest: no playlists and no previous night, so neither rail shows and the hint does. */
export const isFirstTimer = (lists: DiscoverLists): boolean =>
	(lists.playlists?.length ?? 0) === 0 && !lists.shelves?.some((s) => s.id === 'you-sang-last-time');

/** What the page draws, in the server's order (G-05 §7): each song shelf, and the crate tiles where the `crates`
 *  marker is. With no marker the tiles go after the song shelves. shortcut: the `your-playlists` marker draws nothing;
 *  the playlists rail stays after the shelves until G-12's cards. */
export type DiscoverBlock = { kind: 'shelf'; shelf: Shelf } | { kind: 'crates' };
export function discoverBlocks(shelves: Shelf[], hasCrates: boolean): DiscoverBlock[] {
	const out: DiscoverBlock[] = [];
	for (const s of shelves) {
		if (s.songs.length > 0) out.push({ kind: 'shelf', shelf: s });
		else if (s.id === 'crates' && hasCrates) out.push({ kind: 'crates' });
	}
	if (hasCrates && !out.some((b) => b.kind === 'crates')) out.push({ kind: 'crates' });
	return out;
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
