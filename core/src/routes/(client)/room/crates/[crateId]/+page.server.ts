// C-13 Crate editor: the crate (D-09) from its own API through `fetch`, as G-08 reads it, so an unknown crate is this
// page's 404 (S-03 on arrival, C-13-AT-15). Any other failure is the page's error line.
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
	if (fixtureHolds(locals)) return { id: params.crateId, crate: new Promise<CrateLoad>(() => {}) };
	let res: Response;
	try {
		// `?all=1`: every crate C-12 lists opens here, read-only when `crates` is locked (#4939).
		res = await fetch(`/api/room/crates/${encodeURIComponent(params.crateId)}?all=1`);
	} catch {
		return { id: params.crateId, crate: Promise.resolve<CrateLoad>(null) };
	}
	if (res.status === 404) error(404, 'not_found');
	const body = (await res.json().catch(() => null)) as ApiOk<Crate> | ApiError | null;
	return { id: params.crateId, crate: Promise.resolve<CrateLoad>(body?.ok ? body.data : null) };
};
