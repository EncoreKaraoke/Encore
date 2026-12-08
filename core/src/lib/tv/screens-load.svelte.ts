// #3799: the T- screens a night shows once or never (`lazy-screens.ts`) load with one dynamic import(), off /tv's boot
// path: a moment after the first paint, or at once when one of them is up. /tv's page load awaits them when its first
// paint shows one, so the server renders it and hydration finds it in. See docs/FRONTEND.md, "TV lazy screens".
import type * as Lazy from './lazy-screens';
import type { TvScreenId } from './screen-of';

const LAZY: ReadonlySet<TvScreenId | null> = new Set(['T-03', 'T-05', 'T-08', 'T-11', 'T-12', 'T-15', 'T-16']);

/** The lazy screens once their chunk is in; null until then. */
export const screens = $state<{ in: typeof Lazy | null }>({ in: null });
let loading: Promise<void> | null = null;

/** Loads the lazy screens once; a failed import (a blip, an old cached page) is tried again on the next call. */
export function loadScreens(): Promise<void> {
	if (screens.in) return Promise.resolve();
	loading ??= import('./lazy-screens').then(
		(m) => void (screens.in = m),
		() => void (loading = null)
	);
	return loading;
}

/** Loads them now when `id` is one of them. */
export const loadScreen = (id: TvScreenId | null): Promise<void> => (LAZY.has(id) ? loadScreens() : Promise.resolve());
