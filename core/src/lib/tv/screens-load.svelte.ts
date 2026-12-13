// #3799: the T- screens a night shows once or never (`lazy-screens.ts`) load with one dynamic import(), off /tv's boot
// path: a moment after the first paint, or at once when one of them is up. /tv's page load awaits them when its first
// paint shows one, so the server renders it and hydration finds it in. See docs/FRONTEND.md, "TV lazy screens".
// #4289: T-04, the stage, loads the same way with an import() of its own (`lazy-stage.ts`).
import type * as Lazy from './lazy-screens';
import type * as Stage from './lazy-stage';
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
/** The lazy screens once their chunk is in, and the stage once its own is; null until then. */
export const screens = $state<{ in: typeof Lazy | null; stage: typeof Stage | null }>({ in: null, stage: null });

/** `id`'s module is in, or it needs none: TvApp draws T-02 in its place until then. */
export const isIn = (id: TvScreenId | null): boolean =>
	id === 'T-04' ? screens.stage !== null : !LAZY.has(id) || screens.in !== null;

// tv-bundle.mjs finds the lazy chunks by these import()s' single-quoted relative paths; keep them written so.
export const loadScreens = lazyLoader(
	() => import('./lazy-screens'),
	(m) => void (screens.in = m)
);
export const loadStage = lazyLoader(
	() => import('./lazy-stage'),
	(m) => void (screens.stage = m)
);

/** Loads `id`'s module now when it is lazy. */
export const loadScreen = (id: TvScreenId | null): Promise<boolean> =>
	id === 'T-04' ? loadStage() : LAZY.has(id) ? loadScreens() : Promise.resolve(true);

/** The lazy screens, then the stage's chunk once theirs is in, so each lands in a task of its own (#4289). */
export const loadAll = (): Promise<unknown> => loadScreens().then(() => loadStage());

/** #3799: the lazy screens `ms` after the first paint, so even T-16 is in before a drop: an offline TV can't fetch
 *  it (TV-29 keeps idle callbacks off the TV). Returns the cancel (#5463). */
export function prefetchScreens(ms: number): () => void {
	const t = setTimeout(() => void loadAll(), ms);
	return () => clearTimeout(t);
}

/** While `id` is up and not in: tries again with a backoff, then reloads (`retryLoad`). Returns the stop. */
export const retryScreens = (id: TvScreenId | null, online: () => boolean): (() => void) =>
	retryLoad({ load: () => loadScreen(id), online });
