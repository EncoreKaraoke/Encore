// G-09 All crates (D-09): every crate guests can see, streamed so the title draws at once and the tiles follow
// (S-04). The crates API's own read (crates/reads.ts), so its guest filter (visible, 3+ ready) holds; a list that
// fails is null, and the page shows its error line.
import type { PageServerLoad } from './$types';
import type { CrateSummary } from '$lib/contract';
import { crateList } from '$lib/server/crates/reads';
import { readData } from '$lib/server/reads/result';
import { heldUnlessFixture } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31), as G-05's load does; S-09 while starting.
	if ((await event.parent()).starting) return whileStarting();
	const crates = heldUnlessFixture(event.locals, async (): Promise<CrateSummary[] | null> => {
		try {
			return readData(crateList(event, new URLSearchParams()));
		} catch {
			return null;
		}
	});
	return { crates };
};
