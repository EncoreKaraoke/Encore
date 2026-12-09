// #3799: a first paint on a lazy screen (T-03 to T-05, T-08 to T-16; T-04 since #4289) waits for its module here, on the
// server and again before hydration, so the page paints it as it did when every screen was in the route's chunk.
// #2204's debug hints are read here too, with debug on, so TvApp mounts with them.
import { screenOf } from '$lib/tv/screen-of';
import { loadScreen } from '$lib/tv/screens-load.svelte';
import { loadHints } from '$lib/tv/debug';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ data }) => {
	await Promise.all([
		data.first && loadScreen(screenOf(data.first.tv, { offlineMs: 0, audio: 'unknown' })),
		loadHints()
	]);
	return data;
};
