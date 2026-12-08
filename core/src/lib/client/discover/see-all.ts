// G-07 See all: the pure parts (the slug map, the `f` filter, the pages joined), so each rule is unit-tested once.
// The page and its load hand these their inputs.
import type { SeeAllShelfId, Song } from '$lib/contract';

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

/** The next page joined to the rows so far, in the server's order. A song already shown is not shown twice: keys are
 *  song ids (AR-13), so a song that moved between two page reads keeps its first place. */
export function joinPages(shown: Song[], next: Song[]): Song[] {
	const seen = new Set(shown.map((s) => s.id));
	return [...shown, ...next.filter((s) => !seen.has(s.id))];
}
