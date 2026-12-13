// C-13 Crate editor: the crate (D-09) from its API's own read (crates/reads.ts), as G-08 reads it, so an unknown
// crate is this page's 404 (S-03 on arrival, C-13-AT-15). Any other failure is the page's error line.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { Crate } from '$lib/contract';
import type { CrateLoad } from '$lib/client/crate/crate';
import { crateRead } from '$lib/server/crates/reads';
import type { Read } from '$lib/server/reads/result';
import { fixtureHolds } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	const id = event.params.crateId;
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31), before anything is read; S-09 while
	// the box is starting.
	if ((await event.parent()).starting) return whileStarting();
	// A fixture room's `?state=loading` keeps it on the way, for S-04's skeleton.
	if (fixtureHolds(event.locals)) return { id, crate: new Promise<CrateLoad>(() => {}) };
	let r: Read<Crate> | null;
	try {
		// `all`: every crate C-12 lists opens here, read-only when `crates` is locked (#4939).
		r = crateRead(event, id, true);
	} catch {
		r = null;
	}
	if (r && !r.ok && r.status === 404) error(404, 'not_found');
	return { id, crate: Promise.resolve<CrateLoad>(r?.ok ? r.data : null) };
};
