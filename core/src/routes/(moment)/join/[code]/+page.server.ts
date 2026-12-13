// G-01: which view `/join/[code]` shows is decided here, from the join preview (D-33) read as its own API reads it,
// with this phone's cookies (#5577). The preview streams (`lookup`), so the page says "Finding the party…" while it's
// on the way (§5); a server fault rejects it, and the page keeps looking.
// A phone the preview recognises (`you`, from its cookies only) is G-03's Welcome back, on the page.
import type { PageServerLoad } from './$types';
import { viewOf, type JoinLookup } from '$lib/client/join/name';
import { fixtureYou } from '$lib/server/fixture-returning';
import { joinRead } from '$lib/server/singers/reads';
import { loadFault } from '$lib/server/reads/result';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31's: a phone already in goes home). While the
	// box is starting the layout shows S-09, so no preview is asked for.
	if ((await event.parent()).starting) return whileStarting();
	const code = event.params.code;
	const lookup = (async (): Promise<JoinLookup> => {
		const r = joinRead(event, code);
		const view = viewOf(r.ok ? 200 : r.status, r.ok ? undefined : r.code, r.ok && r.data.full);
		if (view === 'error') throw new Error('internal');
		const preview = r.ok ? r.data : null;
		// D-32 `?state=returning`: a fixture build's stand-in for a phone the preview recognises (fixture-returning.ts).
		const you = preview?.you ?? fixtureYou(event.locals) ?? undefined;
		return { view, preview: preview && { ...preview, ...(you && { you }) } };
	})();
	// The page shows a rejection (Still looking); this logs it rather than leave it an unhandled one on the server.
	lookup.catch((e: unknown) => loadFault(event, e));
	return { code, lookup };
};
