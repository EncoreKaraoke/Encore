// D-46 POST /api/admin/accounts/{personId}/sign-out-phones -> ApiOk<{ signedOut }>: sign out every phone a kept
// person is kept on and forget the person, so they can join fresh and tap Keep me again (today's Reset phones, moved
// by D-03). `signedOut` is how many phones that was. Admin only. See docs/SERVER.md#kept-people.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { forgetPerson } from '$lib/server/people/keep';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const personId = params.personId ?? '';
	if (!app.people.exists(personId)) return apiError(404, 'not_found');
	const signedOut = app.people.devicesOf(personId).length;
	forgetPerson(app, personId);
	return apiOk({ signedOut });
};
