// #3799: a first paint on a lazy screen (T-03, T-05, T-08, T-11, T-12, T-15, T-16) waits for its module here, on the
// server and again before hydration, so the page paints it as it did when every screen was in the route's chunk.
import { screenOf } from '$lib/tv/screen-of';
import { loadScreen } from '$lib/tv/screens-load.svelte';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ data }) => {
	if (data.first) await loadScreen(screenOf(data.first.tv, { offlineMs: 0, audio: 'unknown' }));
	return data;
};
