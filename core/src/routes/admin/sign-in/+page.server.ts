// A-04 §1: already signed in, sign-in goes straight on to `next`; a 404 unless previewed (DL-BLD-58).
import type { PageServerLoad } from './$types';
import { signInOnward } from '$lib/server/admin-gate';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { admin } = await parent();
	signInOnward(admin.signedIn, url);
};
