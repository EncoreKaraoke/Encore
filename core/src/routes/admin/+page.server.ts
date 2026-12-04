import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { requireHost } from '$lib/server/host-gate';

// Host only: the kept people, with a saved account's username, for Accounts. Never a hash, a code or a device.
export const load: PageServerLoad = async (event) => {
	// shim: legacy-adapter. The layout gate first: a previewed box sends signed out to /admin/sign-in (ADM-SH-10);
	// otherwise requireHost below sends it to /host, as before A-04's switch PR.
	await event.parent();
	requireHost(event);
	const app = getApp();
	return {
		accounts: app.people.list().map((p) => ({ ...p, username: app.people.loginOf(p.id)?.username ?? null }))
	};
};
