// G-08 Crate: one crate's songs (D-09), from its own API through `fetch`, so the API's rules hold: a crate a guest may
// not see (hidden, or under 3 ready) is its 404, and that is S-03 on arrival. Any other failure is the error line.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ApiError, ApiOk, Crate } from '$lib/contract';
import type { CrateLoad } from '$lib/client/crate/crate';
import { fixtureHolds } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async ({ fetch, locals, params, parent }) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31), before anything is fetched; S-09 while
	// the box is starting.
	if ((await parent()).starting) return whileStarting();
	// A fixture room's `?state=loading` keeps it on the way, for S-04's skeleton.
	if (fixtureHolds(locals)) return { crate: new Promise<CrateLoad>(() => {}) };
	let res: Response;
	try {
		res = await fetch(`/api/room/crates/${encodeURIComponent(params.crateId)}`);
	} catch {
		return { crate: Promise.resolve<CrateLoad>(null) };
	}
	// Awaited, so the 404 is this page's own status (S-03), not a streamed 200.
	if (res.status === 404) error(404, 'not_found');
	const body = (await res.json().catch(() => null)) as ApiOk<Crate> | ApiError | null;
	return { crate: Promise.resolve<CrateLoad>(body?.ok ? body.data : null) };
};
