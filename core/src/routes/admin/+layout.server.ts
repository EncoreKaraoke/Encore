// ADM-SH-10: the admin session gate (`adminGate`). Signed out, only A-04 and A-05 render.
import type { LayoutServerLoad } from './$types';
import { isHost } from '$lib/server/host-gate';
import { adminGate } from '$lib/server/admin-gate';
import { getApp } from '$lib/server/app';
import { adminSessionOf, adminTokens } from '$lib/server/admin/session';
import { adminSnapshot } from '$lib/server/admin/snapshot';
import { errorLine } from '$lib/error-report';

// Reading url.pathname makes SvelteKit rerun this on every admin navigation, so a session lost mid-use is caught there.
export const load: LayoutServerLoad = ({ cookies, url, request }) => {
	const signedIn = isHost(cookies);
	adminGate(signedIn, url);
	return { admin: { signedIn, seed: signedIn ? seedOf(request) : null } };
};

/** 00-shell §1/§7: the AdminSnapshot the shell renders from before its socket's hello. Sent on client navigations
 *  too, as sign-in's is (#4992): `openAdmin` takes it only while the store is empty, so later ones go unused. Null when it can't be read: the page then waits for the socket, as before. */
function seedOf(request: Request) {
	try {
		const app = getApp();
		const session = adminSessionOf(app, adminTokens(request.headers.get('cookie')));
		return session ? adminSnapshot(app, session) : null;
	} catch (err) {
		console.error(`[core] admin seed failed: ${errorLine(err)}`);
		return null;
	}
}
