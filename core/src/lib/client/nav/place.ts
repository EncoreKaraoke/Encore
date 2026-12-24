// G-19 §4 (01 §2.1), ENC-NGSH-001: which of the three tabs is lit, from the BASE page: the page under an open sheet or
// the drawer, never the overlay's own URL. Pure, so the table is unit-tested.
export type Place = 'room' | 'search' | 'you';

/** The tab a path belongs to, or null for Profile and its pages, which are pushed over whichever tab opened them and
 *  keep it lit (AT-SH-02). Room's host pages light Room; Playlists lives under You. Everything else is opened from
 *  Room: the drawer's `/line` and `/now`, a song, a crate, and G-15's `/save/…` opened cold (DL-BLD-192). */
export function placeOf(path: string): Place | null {
	const [, first = '', second, third] = path.split('/');
	if (first === 'search') return 'search';
	if (first === 'playlists') return 'you';
	if (first === 'you') return second ? null : 'you';
	if (first === 'profile') return null;
	// ENC-NGSR-004: a song's pushed Save and Sing it with someone keep the tab that pushed them, as Profile does.
	if (first === 'song' && (third === 'save' || third === 'duet')) return null;
	return 'room';
}

/** A route id such as `/(client)/playlists/[id]` as the path it serves, its groups dropped. */
const routePath = (id: string): string => id.replace(/\/\([^)]+\)/g, '') || '/';

/** The lit tab for this page. Under a shallow sheet or the drawer the URL is the overlay's, so the route that is
 *  still mounted (`page.route.id`) names the base page. A Profile page keeps `before`, the tab lit when it was pushed;
 *  opened cold, it is You's. */
export function currentPlace(
	p: { pathname: string; routeId: string | null; overlay: boolean },
	before: Place | null = null
): Place {
	return placeOf(p.overlay && p.routeId ? routePath(p.routeId) : p.pathname) ?? before ?? 'you';
}
