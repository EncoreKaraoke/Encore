// G-07 See all: the pure parts (the slug map, the `f` filter, a song's tags, the pages joined), so each rule is
// unit-tested once. The page and its load hand these their inputs.
import { t } from '$lib/copy';
import type { SeeAllShelfId, Song } from '$lib/contract';
import type { SongView, TagView } from '$lib/party/types';
import { songViewOf } from './discover';

/** G-07 §1: the route's slug → the shelf (D-10). Anything else is S-03. */
export const SHELF_OF_SLUG: Record<string, SeeAllShelfId> = {
	room: 'room-loves',
	tonight: 'sung-tonight',
	last: 'you-sang-last-time',
	ready: 'ready-tonight'
};
export const shelfOfSlug = (slug: string): SeeAllShelfId | null =>
	Object.hasOwn(SHELF_OF_SLUG, slug) ? SHELF_OF_SLUG[slug]! : null;

/** The chip the URL names: `?f=ready` is the only filter (D-10); no `f` is All. */
export type SeeAllFilter = 'all' | 'ready';
export const filterOf = (f: string | null): SeeAllFilter => (f === 'ready' ? 'ready' : 'all');
/** G-07 §7, AT-14: an `f` the server doesn't take is dropped before any request is sent. */
export const badFilter = (f: string | null): boolean => f !== null && f !== 'ready';

/** C2's tags for a row: why it can't be sung at once, then Duet, then "Sung 6× here" from 3 (app.js `tagsFor`; up
 *  to two show). */
export function tagsOf(s: Pick<Song, 'state' | 'duet' | 'sung'>): TagView[] {
	const tag = t.song.tag;
	const out: TagView[] = [];
	if (s.state === 'prep') out.push({ label: tag.prep, variant: 'warn', icon: 'cloud', spoken: tag.prepLabel });
	else if (s.state === 'cant') out.push({ label: tag.cant, variant: 'no', icon: 'alert' });
	else if (s.state === 'held') out.push({ label: tag.held, variant: 'info', icon: 'pause' });
	if (s.duet) out.push({ label: tag.duet, variant: 'neutral', icon: 'duet' });
	if ((s.sung ?? 0) > 2) out.push({ label: tag.sung(s.sung!), variant: 'neutral' });
	return out;
}

/** The server's song as a row (C2, with its tags). Its sign colour is the one the wire gives (a served fixture room's
 *  songs carry the prototype's, as PlaylistNameSheet reads it), else it turns along the list. */
export const rowViewOf = (s: Song, i: number): SongView => {
	const own = (s as { signColour?: SongView['signColour'] }).signColour;
	return { ...songViewOf(s, i), ...(own ? { signColour: own } : {}), tags: tagsOf(s) };
};

/** A Discover shelf's tile: its tags (the card shows one, only when not ready), and the song's own sign colour when
 *  the server sends one, as party.js gives each song its colour. shortcut: the wire Song has no signColour until D-36
 *  (as the party store reads it), so without one the colour turns along the shelf. */
export const tileViewOf = (s: Song & Partial<Pick<SongView, 'signColour'>>, i: number): SongView => ({
	...rowViewOf(s, i),
	...(s.signColour ? { signColour: s.signColour } : {})
});

/** The next page joined to the rows so far, in the server's order. A song already shown is not shown twice: keys are
 *  song ids (AR-13), so a song that moved between two page reads keeps its first place. */
export function joinPages(shown: Song[], next: Song[]): Song[] {
	const seen = new Set(shown.map((s) => s.id));
	return [...shown, ...next.filter((s) => !seen.has(s.id))];
}
