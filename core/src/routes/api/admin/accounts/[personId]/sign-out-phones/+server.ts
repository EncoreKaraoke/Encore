// D-46 POST /api/admin/accounts/{personId}/sign-out-phones -> ApiOk<{ signedOut }> (A-18 "Sign out phones", #2547):
// every phone the person is kept on is signed out and its room session ends; the account stays. `signedOut` is how
// many phones that was. Admin only. See docs/SERVER.md#kept-people.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { signOutPhones } from '$lib/server/people/keep';
import { isListed } from '$lib/server/people/admin';

export const POST: RequestHandler = async ({ cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const personId = params.personId ?? '';
	if (!isListed(app, personId)) return apiError(404, 'not_found');
	return apiOk({ signedOut: signOutPhones(app, personId) });
};
