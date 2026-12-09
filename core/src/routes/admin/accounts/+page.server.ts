// A-17 Accounts: admin only, gated as A-12 is (the layout gate first: signed out lands on sign-in; then the host check).
import type { PageServerLoad } from './$types';
import { requireHost } from '$lib/server/host-gate';

export const load: PageServerLoad = async (event) => {
	await event.parent();
	requireHost(event);
};
