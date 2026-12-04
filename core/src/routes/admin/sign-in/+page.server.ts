// A-04 §1: already signed in, sign-in has nothing to ask, so it goes straight on to `next` (or A-06).
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { safeAdminNext } from '$lib/admin/next';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { admin } = await parent();
	if (admin.signedIn) redirect(303, safeAdminNext(url.searchParams.get('next')));
};
