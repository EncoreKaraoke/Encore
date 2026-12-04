// A-04 §1: already signed in, sign-in goes straight on to `next` (not the guest panel); a 404 unless previewed
// (DL-BLD-58). The guest panel names who runs the box, and nothing else about it (§5).
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { signInOnward } from '$lib/server/admin-gate';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { admin } = await parent();
	signInOnward(admin.signedIn, url);
	return { adminName: url.searchParams.has('guest') ? getApp().people.adminName() : null };
};
