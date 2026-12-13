// G-07 See all (D-10): a history shelf's whole list, its first page streamed so the title and chips draw at once (S-04).
// From the shelf API's own read (shelves/reads.ts), so its rules and redaction hold; a page that fails is null, and the
// page shows its error line. An unknown slug is S-03; an `f` the server doesn't take is dropped before any request (AT-14).
import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ApiError, ApiOk, RoomHistory } from '$lib/contract';
import { readOrNull } from '$lib/server/reads/result';
import { shelfPageRead } from '$lib/server/shelves/reads';
import { badFilter, filterOf, shelfOfSlug } from '$lib/client/discover/see-all';
import { heldUnlessFixture } from '$lib/server/fixture-fault';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	const { fetch, locals, params, parent, url } = event;
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31), as G-05's load does; S-09 while starting.
	if ((await parent()).starting) return whileStarting();
	const shelf = shelfOfSlug(params.shelf);
	if (!shelf) error(404, 'not_found');
	if (badFilter(url.searchParams.get('f'))) {
		const clean = new URL(url);
		clean.searchParams.delete('f');
		redirect(307, clean.pathname + clean.search);
	}
	const f = filterOf(url.searchParams.get('f'));
	const first = heldUnlessFixture(locals, () =>
		readOrNull(() => shelfPageRead(event, shelf, null, f === 'ready' ? 'ready' : null))
	);
	// #2881: The room loves' head, streamed beside the list; a failed read draws no head rather than an error.
	const history = heldUnlessFixture(locals, async (): Promise<RoomHistory | null> => {
		if (shelf !== 'room-loves') return null;
		try {
			const body = (await (await fetch('/api/room/history')).json()) as ApiOk<RoomHistory> | ApiError;
			return body.ok ? body.data : null;
		} catch {
			return null;
		}
	});
	return { shelf, f, first, history };
};
