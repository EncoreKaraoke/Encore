import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { requireHost } from '$lib/server/host-gate';
import { listedPeople } from '$lib/server/people/admin';
import { previewUi } from '$lib/server/preview-ui';

// A previewed box's /admin is A-06, fed by the admin channel; otherwise the old Accounts page, host only: the kept
// people, with a saved account's username. Never a hash, a code or a device.
export const load: PageServerLoad = async (event) => {
	// shim: legacy-adapter. The layout gate first: a previewed box sends signed out to /admin/sign-in (ADM-SH-10);
	// otherwise requireHost below sends it to /host, as before A-04's switch PR.
	await event.parent();
	requireHost(event);
	if (previewUi()) return { accounts: null };
	const app = getApp();
	// D-46: a person being merged away is gone at once, though the merge waits out its Undo window.
	return {
		accounts: listedPeople(app).map((p) => ({ ...p, username: app.people.loginOf(p.id)?.username ?? null }))
	};
};
