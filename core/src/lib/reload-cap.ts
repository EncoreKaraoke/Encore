// #3927's cap on a page reloading itself, shared by the TV's lazy screens (#3799) and a page moving to a new build
// (#4133): one count in sessionStorage, so neither can loop and the two together can't either.

/** At most `RELOADS` reloads in `RELOAD_WINDOW_MS`, counted in sessionStorage across them. */
const RELOADS = 2;
const RELOAD_WINDOW_MS = 5 * 60_000;
const RELOADS_KEY = 'encore:tv-lazy-reloads';

/** True, and the reload counted, while fewer than `RELOADS` happened in the window. No storage: false, no loop. */
export function mayReload(
	store: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.sessionStorage,
	now = Date.now()
): boolean {
	if (!store) return false;
	try {
		const recent = (JSON.parse(store.getItem(RELOADS_KEY) ?? '[]') as number[]).filter(
			(t) => now - t < RELOAD_WINDOW_MS
		);
		if (recent.length >= RELOADS) return false;
		store.setItem(RELOADS_KEY, JSON.stringify([...recent, now]));
		return true;
	} catch {
		return false;
	}
}

/** A build reload's cap: once `cap` refuses, it refuses for the page's life, so a page whose core keeps changing build
 *  moves twice, not twice every five minutes (#4151 review). */
export function onceCap(cap: () => boolean = () => mayReload()): () => boolean {
	let spent = false;
	return () => !spent && (cap() || ((spent = true), false));
}
