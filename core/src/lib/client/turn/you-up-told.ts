// #4628 tells a phone that (re)connects during its own turn's intro that it's up, once per socket. A page load opens a
// new socket, so the tab keeps the turn it was last told for: a reload or a typed address in the same intro stays where
// it is, and a tab that never heard it (asleep through the start) is still taken to /turn.

/** The turn this tab was last told it is up for, in `sessionStorage`. */
export const YOU_UP_KEY = 'enc.you-up';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** True the first time this tab is told `turnId` is up, false after for the same turn. With no storage every telling
 *  is the first, as before #4628. */
export function firstTelling(store: Store | null, turnId: string): boolean {
	try {
		if (store?.getItem(YOU_UP_KEY) === turnId) return false;
		store?.setItem(YOU_UP_KEY, turnId);
	} catch {
		// Storage refused (private mode, quota): the page's own once-per-turn holds.
	}
	return true;
}
