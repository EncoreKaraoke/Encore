// G-05 Discover's lists (D-08, D-09, D-10), streamed so the page and the Now bar draw at once and the shelves follow
// (S-04). Each comes from its own API through `fetch`, so the API's own rules and redaction hold; a list that fails is
// null, and the page shows the error line. shortcut: this is `/discover` until G-05's switch PR (#2010) deletes the old
// phone root and moves it to `/` (DL-BLD-58).
import type { PageServerLoad } from './$types';
import type { ApiError, ApiOk, CrateSummary, PlaylistSummary, Shelf } from '$lib/contract';
import { DISCOVER_LISTS, type DiscoverLists } from '$lib/client/discover/discover';
import { heldUnlessFixture } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async ({ fetch, locals, parent, depends }) => {
	depends(DISCOVER_LISTS);
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31): a page load runs beside its layout's, so
	// without this a guarded page streamed a 200 and its API fetches ran anyway (#2475 review). S-09 while starting.
	if ((await parent()).starting) return whileStarting();
	const get = async <T>(path: string): Promise<T | null> => {
		try {
			const res = await fetch(path);
			const body = (await res.json()) as ApiOk<T> | ApiError;
			return body.ok ? body.data : null;
		} catch {
			return null;
		}
	};
	// No `?phase=`: the server reads the room's phase, the one the page shows, and Discover refetches when it moves.
	const lists = heldUnlessFixture(locals, async (): Promise<DiscoverLists> => {
		const [shelves, crates, playlists, surprise] = await Promise.all([
			get<Shelf[]>('/api/room/shelves'),
			get<CrateSummary[]>('/api/room/crates'),
			get<PlaylistSummary[]>('/api/me/playlists'),
			// G-11: Surprise me hides on D-36's 404 (fewer than 3 qualify); any other answer keeps it.
			fetch('/api/room/surprise').then(
				(r) => r.status !== 404,
				() => true
			)
		]);
		return { shelves, crates, playlists, surprise };
	});
	return { lists };
};
