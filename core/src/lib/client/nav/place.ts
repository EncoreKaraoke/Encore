// G-19 §4 (01 §2.1): which of the three places is lit, from the BASE page: the page under an open sheet or the
// drawer, never the overlay's own URL. Pure, so the table is unit-tested.
export type Place = 'discover' | 'playlists' | 'you';

/** The place a path belongs to. The drawer's `/line` and `/now`, and G-15's `/save/…`, opened cold, sit over Discover
 *  (DL-BLD-192). */
export function placeOf(path: string): Place {
	const first = path.split('/')[1] ?? '';
	if (first === 'playlists') return 'playlists';
	if (first === 'you' || first === 'room') return 'you';
	return 'discover';
}

/** A route id such as `/(client)/playlists/[id]` as the path it serves, its groups dropped. */
const routePath = (id: string): string => id.replace(/\/\([^)]+\)/g, '') || '/';

/** The lit place for this page. Under a shallow sheet or the drawer the URL is the overlay's, so the route that is
 *  still mounted (`page.route.id`) names the base page. */
export function currentPlace(p: { pathname: string; routeId: string | null; overlay: boolean }): Place {
	return placeOf(p.overlay && p.routeId ? routePath(p.routeId) : p.pathname);
}
