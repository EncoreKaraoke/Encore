// #3840: how the screens reach the page's one TvViews, through Svelte's context.
import { getContext, setContext } from 'svelte';
import type { TvSnapshot } from '$lib/contract';
import { TvViews } from './tv-store.svelte';

const VIEWS = Symbol('tv-views');

/** `/tv` hands its store's views to every screen under it. */
export const provideTvViews = (views: TvViews): void => void setContext(VIEWS, views);

/** A screen's views: the page's, or, for a screen drawn alone (a unit test, a gallery), its own over `tv`. */
export const tvViews = (tv: () => TvSnapshot): TvViews => getContext<TvViews | undefined>(VIEWS) ?? new TvViews(tv);
