// G-01: which view `/join/[code]` shows is decided here, from the join preview (D-33) read through its own API with
// this phone's cookies. The preview streams (`lookup`), so the page says "Finding the party…" while it's on the way
// (§5); a fetch that fails or a server fault rejects it, and the page keeps looking.
// A phone the preview recognises (`you`, from its cookies only) is G-03's Welcome back, on the page.
import type { PageServerLoad } from './$types';
import type { ApiError, ApiOk } from '$lib/contract';
import type { JoinPreview } from '$lib/contract/join';
import { viewOf, type JoinLookup } from '$lib/client/join/name';
import { fixtureYou } from '$lib/server/fixture-returning';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async ({ fetch, params, parent, locals }) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31's: a phone already in goes home). While the
	// box is starting the layout shows S-09, so no preview is asked for.
	if ((await parent()).starting) return whileStarting();
	const code = params.code;
	const lookup = (async (): Promise<JoinLookup> => {
		const res = await fetch(`/api/join/${encodeURIComponent(code)}`);
		const body = (await res.json().catch(() => null)) as (ApiOk<JoinPreview> | ApiError) | null;
		const view = viewOf(res.status, body && !body.ok ? body.code : undefined, !!(body?.ok && body.data.full));
		if (view === 'error') throw new Error('internal');
		const preview = body?.ok ? body.data : null;
		// D-32 `?state=returning`: a fixture build's stand-in for a phone the preview recognises (fixture-returning.ts).
		const you = preview?.you ?? fixtureYou(locals) ?? undefined;
		return { view, preview: preview && { ...preview, ...(you && { you }) } };
	})();
	// The page shows a rejection (Still looking); this keeps it from being an unhandled one on the server.
	lookup.catch(() => {});
	return { code, lookup };
};
