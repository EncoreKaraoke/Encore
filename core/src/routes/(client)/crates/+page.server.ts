// G-09 All crates (D-09): every crate guests can see, streamed so the title draws at once and the tiles follow
// (S-04). From the crates API through `fetch`, so its guest filter (visible, 3+ ready) holds; a list that fails is null,
// and the page shows its error line.
import type { PageServerLoad } from './$types';
import type { ApiError, ApiOk, CrateSummary } from '$lib/contract';
import { heldUnlessFixture } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async ({ fetch, locals, parent }) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31), as G-05's load does; S-09 while starting.
	if ((await parent()).starting) return whileStarting();
	const crates = heldUnlessFixture(locals, async (): Promise<CrateSummary[] | null> => {
		try {
			const res = await fetch('/api/room/crates');
			const body = (await res.json()) as ApiOk<CrateSummary[]> | ApiError;
			return body.ok ? body.data : null;
		} catch {
			return null;
		}
	});
	return { crates };
};
