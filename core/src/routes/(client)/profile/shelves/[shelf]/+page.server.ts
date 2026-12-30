// ENC-NGRM-002, ENC-NGSET-012: one shelf's options, pushed from its cog on the phone's Room tab. An unknown shelf is
// its 404 (S-03). The lead crate shelf names its crate (`?crate=`), read through the crates API's own list
// (crates/reads.ts), so its guest filter holds; a crate that isn't there leaves the page its Show on home row.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isShelfId } from '$lib/client/discover/discover';
import { crateList } from '$lib/server/crates/reads';
import { readOrNull } from '$lib/server/reads/result';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31); S-09 while starting.
	if ((await event.parent()).starting) return whileStarting();
	const shelf = event.params.shelf;
	if (!isShelfId(shelf)) error(404, 'not_found');
	const id = shelf === 'featured-crate' ? event.url.searchParams.get('crate') : null;
	const crates = id ? await readOrNull(event, () => crateList(event, new URLSearchParams())) : null;
	return { shelf, crate: crates?.find((c) => c.id === id) ?? null };
};
