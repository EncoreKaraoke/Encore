// ADM-SH-10: the admin session gate. Signed out, only A-04 and A-05 render; every other /admin URL goes to sign-in.
import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { isHost } from '$lib/server/host-gate';
import { isAdminDoor, signInHref } from '$lib/admin/next';

// Reading url.pathname makes SvelteKit rerun this on every admin navigation, so a session lost mid-use is caught there.
export const load: LayoutServerLoad = ({ cookies, url }) => {
	const signedIn = isHost(cookies);
	if (!signedIn && !isAdminDoor(url.pathname)) redirect(303, signInHref(url.pathname, url.search));
	return { admin: { signedIn } };
};
