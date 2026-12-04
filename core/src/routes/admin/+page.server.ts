import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { requireHost } from '$lib/server/host-gate';

// Host only: the kept people, with a saved account's username, for Accounts. Never a hash, a code or a device.
export const load: PageServerLoad = async (event) => {
	// shim: legacy-adapter. The layout gate first, so signed out lands on /admin/sign-in (ADM-SH-10), not /host.
	await event.parent();
	requireHost(event);
	const app = getApp();
	return {
		accounts: app.people.list().map((p) => ({ ...p, username: app.people.loginOf(p.id)?.username ?? null }))
	};
};
