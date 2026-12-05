// A-17 Accounts: admin only, gated as A-12 is (the layout gate first: signed out lands on sign-in; then the host check).
// `via` says whether this browser holds the key's own session, which giving admin power needs (D-46).
import type { PageServerLoad } from './$types';
import { adminVia, requireHost } from '$lib/server/host-gate';

export const load: PageServerLoad = async (event) => {
	await event.parent();
	requireHost(event);
	return { via: adminVia(event.cookies) };
};
