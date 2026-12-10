// G-08 Crate: the pure part (what Edit crate is), unit-tested once. Rows, tags and the `f` filter are G-07's
// (`discover/see-all.ts`).
import type { Crate } from '$lib/contract';
import type { Capability } from '$lib/party/types';

/** The page's crate as the server load hands it over: null when the GET failed (not a 404, which is S-03). */
export type CrateLoad = Crate | null;

/** The empty list's card: "None of these are ready now" with Show all only when Ready hid songs; a crate with none
 *  at all says Nothing here yet, as See all does, so Show all is never a button that does nothing (#5299). */
export const emptyOf = (filter: 'all' | 'ready', total: number): 'none-ready' | 'empty' =>
	filter === 'ready' && total > 0 ? 'none-ready' : 'empty';

/** Edit crate (§4, §5): a link, a locked button that opens C-24, or disabled while offline (it's a room control). */
export function editOf(cap: Capability | undefined, online: boolean): 'link' | 'locked' | 'offline' {
	if (!online) return 'offline';
	return cap === 'locked' ? 'locked' : 'link';
}
