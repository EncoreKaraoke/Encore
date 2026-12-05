// G-34 Your night: one night's recap (D-35), from its own API through `fetch`, so the API's rules hold. An unknown or
// deleted night, or one you sang nothing in, is its 404, and that is S-03 on arrival (AR-28). `tonight` is tonight's
// recap. Any other failure is the error line. Universal, so a visit from Your nights reads it in the phone.
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';
import type { ApiError, ApiOk } from '$lib/contract';
import type { NightRecap, TonightRecap } from '$lib/contract/nights';
import type { NightLoad } from '$lib/client/you/night';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageLoad = async ({ fetch, params, parent }) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31), before anything is fetched; S-09 while
	// the box is starting. A fixture room's `?state=loading` (S-04, the layout's `held`): the story card, and no
	// fetch, whose answer would never come.
	const { starting, held } = await parent();
	if (starting) return whileStarting();
	if (held) return { night: null as NightLoad, held: true };
	const tonight = params.id === 'tonight';
	let res: Response;
	try {
		res = await fetch(tonight ? '/api/me/nights/tonight' : `/api/me/nights/${encodeURIComponent(params.id)}`);
	} catch {
		return { night: null as NightLoad, held: false };
	}
	// Awaited, so the 404 is this page's own status (S-03), not a streamed 200. A phone that is nobody's (401
	// `not_joined`) has no nights, so for it no night exists either: S-03, never the error line's Try again.
	if (res.status === 404 || res.status === 401) error(404, 'not_found');
	const body = (await res.json().catch(() => null)) as ApiOk<NightRecap | TonightRecap> | ApiError | null;
	if (!body?.ok) return { night: null as NightLoad, held: false };
	return {
		night: (tonight
			? { kind: 'tonight', recap: body.data as TonightRecap }
			: { kind: 'past', recap: body.data as NightRecap }) as NightLoad,
		held: false
	};
};
