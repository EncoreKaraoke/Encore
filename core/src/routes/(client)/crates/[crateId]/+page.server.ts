// G-08 Crate: one crate's songs (D-09), from its API's own read (crates/reads.ts), so the API's rules hold: a crate a
// guest may not see (hidden, or under 3 ready) is its 404, and that is S-03 on arrival. Any other failure is the error
// line.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { Crate } from '$lib/contract';
import type { CrateLoad } from '$lib/client/crate/crate';
import { crateRead } from '$lib/server/crates/reads';
import type { Read } from '$lib/server/reads/result';
import { fixtureHolds } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31), before anything is read; S-09 while
	// the box is starting.
	if ((await event.parent()).starting) return whileStarting();
	// A fixture room's `?state=loading` keeps it on the way, for S-04's skeleton.
	if (fixtureHolds(event.locals)) return { crate: new Promise<CrateLoad>(() => {}) };
	let r: Read<Crate> | null;
	try {
		r = crateRead(event, event.params.crateId, false);
	} catch {
		r = null;
	}
	// Awaited, so the 404 is this page's own status (S-03), not a streamed 200.
	if (r && !r.ok && r.status === 404) error(404, 'not_found');
	return { crate: Promise.resolve<CrateLoad>(r?.ok ? r.data : null) };
};
