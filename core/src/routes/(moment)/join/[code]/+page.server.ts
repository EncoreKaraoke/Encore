// G-01: which view `/join/[code]` shows is decided here, from the join preview (D-33) read through its own API with
// this phone's cookies. A server fault is S-02.
// shortcut: a phone the preview recognises (`you`) gets G-03 once #1990 builds it; until then the name view opens with
// its name and colour filled in. A starting box (503) is S-09's once #1998 builds it; until then S-02.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { ApiError, ApiOk } from '$lib/contract';
import type { JoinPreview } from '$lib/contract/join';
import { viewOf } from '$lib/client/join/name';

export const load: PageServerLoad = async ({ fetch, params, parent }) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31's: a phone already in goes home).
	await parent();
	const code = params.code;
	const res = await fetch(`/api/join/${encodeURIComponent(code)}`);
	const body = (await res.json().catch(() => null)) as (ApiOk<JoinPreview> | ApiError) | null;
	const view = viewOf(res.status, body && !body.ok ? body.code : undefined);
	if (view === 'error') error(res.status >= 500 ? res.status : 500, 'internal');
	return { code, view, preview: body?.ok ? body.data : null };
};
