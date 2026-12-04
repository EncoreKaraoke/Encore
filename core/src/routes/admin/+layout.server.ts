// ADM-SH-10: the admin session gate (`adminGate`, previewed boxes only). Signed out, only A-04 and A-05 render.
import type { LayoutServerLoad } from './$types';
import { isHost } from '$lib/server/host-gate';
import { adminGate } from '$lib/server/admin-gate';
import { previewUi } from '$lib/server/preview-ui';

// Reading url.pathname makes SvelteKit rerun this on every admin navigation, so a session lost mid-use is caught there.
export const load: LayoutServerLoad = ({ cookies, url }) => {
	const signedIn = isHost(cookies);
	adminGate(signedIn, url);
	// `preview`: the admin channel and its offline banner (ADM-SH-07) are a previewed box's until the switch PRs.
	return { admin: { signedIn, preview: previewUi() } };
};
