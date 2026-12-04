// POST /api/admin/accounts/:personId/sign-out-phones (D-03, was POST /api/host/people/reset): sign out every phone
// a kept person is kept on and forget the person, so they can join fresh and tap Keep me again. Admin only.
// See docs/SERVER.md#kept-people.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { forgetPerson } from '$lib/server/people/keep';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const personId = params.personId ?? '';
	if (!app.people.exists(personId)) return apiError(404, 'not_found');
	forgetPerson(app, personId);
	return json({ reset: true });
};
