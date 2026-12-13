// G-05 Discover's lists (D-08, D-09, D-10), streamed so the page and the Now bar draw at once and the shelves follow
// (S-04). Each comes from its API's own read (the crates', crates/reads.ts) or through `fetch` (#5577 moves the rest),
// so the API's own rules and redaction hold; a list that fails is
// null, and the page shows the error line. The heading's facts come with the page (`first`), so its first paint is its
// last (p22): the night's phase, whether Surprise me shows, and your name.
import type { PageServerLoad } from './$types';
import type { ApiError, ApiOk, CrateSummary, PlaylistSummary, Shelf } from '$lib/contract';
import { DISCOVER_LISTS, type DiscoverFirst, type DiscoverLists } from '$lib/client/discover/discover';
import { getApp } from '$lib/server/app';
import { fixtureHolds, heldUnlessFixture } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';
import { crateList } from '$lib/server/crates/reads';
import { readData } from '$lib/server/reads/result';

export const load: PageServerLoad = async (event) => {
	const { fetch, locals, parent, depends } = event;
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
		const [shelves, crates, playlists] = await Promise.all([
			get<Shelf[]>('/api/room/shelves'),
			Promise.resolve()
				.then(() => readData(crateList(event, new URLSearchParams())))
				.catch((): CrateSummary[] | null => null),
			get<PlaylistSummary[]>('/api/me/playlists')
		]);
		return { shelves, crates, playlists };
	});
	// G-11: Surprise me hides on D-36's `song: null` (fewer than 3 qualify); any other answer, a failure too, keeps it.
	// An in-memory pick, so awaiting it costs the page nothing. A held fixture (S-04) keeps it, held like the lists.
	const surprise =
		fixtureHolds(locals) ||
		(await fetch('/api/room/surprise')
			.then((r) => r.json() as Promise<ApiOk<{ song: unknown }> | ApiError>)
			.then(
				(b) => !(b.ok && b.data.song === null),
				() => true
			));
	const app = getApp();
	// The first name as the room's snapshot gives it (room-snapshot.ts), so the socket's changes nothing.
	const shown = locals.caller.singer?.displayName;
	const first: DiscoverFirst = {
		phase: app.phases.view().phase,
		surprise,
		name: shown === undefined ? null : (shown.split(/\s+/)[0] ?? shown)
	};
	return { lists, first };
};
