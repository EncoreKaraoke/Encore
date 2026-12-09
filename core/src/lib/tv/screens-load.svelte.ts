// #3799: the T- screens a night shows once or never (`lazy-screens.ts`) load with one dynamic import(), off /tv's boot
// path: a moment after the first paint, or at once when one of them is up. /tv's page load awaits them when its first
// paint shows one, so the server renders it and hydration finds it in. See docs/FRONTEND.md, "TV lazy screens".
import type * as Lazy from './lazy-screens';
import type { TvScreenId } from './screen-of';
import { lazyLoader, retryLoad } from './screens-retry';

const LAZY: ReadonlySet<TvScreenId | null> = new Set([
	'T-03',
	'T-05',
	'T-08',
	'T-09',
	'T-10',
	'T-11',
	'T-12',
	'T-13',
	'T-14',
	'T-15',
	'T-16'
]);
/** One of the lazy screens: TvApp draws T-02 in its place until the chunk is in. */
export const isLazy = (id: TvScreenId | null): boolean => LAZY.has(id);

/** The lazy screens once their chunk is in; null until then. */
export const screens = $state<{ in: typeof Lazy | null }>({ in: null });

// tv-bundle.mjs finds the lazy chunk by this import()'s single-quoted relative path; keep it written so.
export const loadScreens = lazyLoader(
	() => import('./lazy-screens'),
	(m) => void (screens.in = m)
);

/** Loads them now when `id` is one of them. */
export const loadScreen = (id: TvScreenId | null): Promise<boolean> =>
	isLazy(id) ? loadScreens() : Promise.resolve(true);

/** While a lazy screen is up and not in: tries again with a backoff, then reloads (`retryLoad`). Returns the stop. */
export const retryScreens = (online: () => boolean): (() => void) => retryLoad({ load: loadScreens, online });
