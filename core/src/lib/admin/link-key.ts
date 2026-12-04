// ADM-SH-14: the admin log link's key (`/admin#k=…`) is read once and leaves the address bar and history at once.

/** The admin layout's context slot: a one-shot getter for the key it took off the URL. */
export const LINK_KEY = Symbol('enc-admin-link-key');
export type TakeLinkKey = () => string | null;

type Loc = Pick<Location, 'hash' | 'pathname' | 'search'>;
type Hist = Pick<History, 'replaceState' | 'state'>;

/** The fragment's `k`, or null; stripped whenever present (even empty), so nothing later can read it off `location`. */
export function takeLinkKey(loc: Loc, hist: Hist): string | null {
	const params = new URLSearchParams(loc.hash.slice(1));
	if (!params.has('k')) return null;
	const key = params.get('k')?.trim() ?? '';
	// history.state is SvelteKit's own entry index; keeping it keeps Back working.
	hist.replaceState(hist.state, '', loc.pathname + loc.search);
	return key || null;
}

/** Hands the key out once, then forgets it, so no copy outlives the sign-in request. */
export function oneShot(key: string | null): TakeLinkKey {
	let held = key;
	return () => {
		const k = held;
		held = null;
		return k;
	};
}
