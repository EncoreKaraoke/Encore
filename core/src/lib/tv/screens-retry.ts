// #3799: loading the lazy screens' chunk, and trying again while one of them is up and it isn't in. Plain TS, so the
// unit suite drives it with its own importer; `screens-load.svelte.ts` wires it to the real import() and TvApp's state.

/** Loads `importer`'s module once into `put`; true once it's in. A failed import is tried again on the next call. */
export function lazyLoader<M>(importer: () => Promise<M>, put: (m: M) => void): () => Promise<boolean> {
	let loaded = false;
	let loading: Promise<boolean> | null = null;
	return () => {
		if (loaded) return Promise.resolve(true);
		loading ??= importer().then(
			(m) => (put(m), (loaded = true)),
			() => ((loading = null), false)
		);
		return loading;
	};
}

/** The waits between tries while a lazy screen is up and not in. */
const RETRY_MS = [2_000, 5_000, 15_000];
/** The wait between tries once the reloads are spent. */
const SPENT_MS = 60_000;
/** At most `RELOADS` reloads in `RELOAD_WINDOW_MS`, counted in sessionStorage across them. */
const RELOADS = 2;
const RELOAD_WINDOW_MS = 5 * 60_000;
const RELOADS_KEY = 'encore:tv-lazy-reloads';

/** True, and the reload counted, while fewer than `RELOADS` happened in the window. No storage: false, no loop. */
function mayReload(store: Pick<Storage, 'getItem' | 'setItem'>, now: number): boolean {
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

/**
 * Tries `load` now, then after each of `waits` in turn, until it succeeds. If the last try fails while the socket is
 * up, reloads the page: the server answers, so the chunk went with an old build. While offline it keeps trying at the
 * last wait. After `RELOADS` reloads in five minutes it stops reloading and tries every `spent` ms. Returns the stop.
 * shortcut: Chromium keeps a failed import() failed for the page's life (the same URL with a query loads), so there
 * the tries can't succeed and the reload is the recovery; they help where the browser fetches again. A retry by the
 * chunk's URL with a query would recover in place, if a blip before the reload ever proves too slow.
 */
export function retryLoad({
	load,
	online,
	reload = () => location.reload(),
	waits = RETRY_MS,
	spent = SPENT_MS,
	store = globalThis.sessionStorage,
	now = Date.now
}: {
	load: () => Promise<boolean>;
	online: () => boolean;
	reload?: () => void;
	waits?: readonly number[];
	spent?: number;
	store?: Pick<Storage, 'getItem' | 'setItem'>;
	now?: () => number;
}): () => void {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const attempt = (i: number) =>
		void load().then((ok) => {
			if (ok || stopped) return;
			if (i < waits.length) timer = setTimeout(() => attempt(i + 1), waits[i]);
			else if (!online()) timer = setTimeout(() => attempt(i), waits.at(-1));
			else if (mayReload(store, now())) reload();
			else timer = setTimeout(() => attempt(i), spent);
		});
	attempt(0);
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}
