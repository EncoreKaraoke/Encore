// D-46 PUT /api/admin/accounts/{personId}/admin { on } -> ApiOk<{ admin, signedOutPhones }>: give or take a login's
// admin power. Giving it needs the key's own session (`via: 'key'`; a login session gets 403 forbidden,
// `detail.need: 'key'`), and signs out every phone the person is kept on, so only a phone they log in on again holds
// it. Taking it away needs neither. 409 stale (`detail.login: 'none'`) for a person with no login. Admin only.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminVia, apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { isListed } from '$lib/server/people/admin';

export const PUT: RequestHandler = async ({ request, cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonBody(request);
	if (!body) return apiError(400, 'bad_request');
	const { on } = body;
	if (typeof on !== 'boolean') return apiError(400, 'bad_request');
	if (on && adminVia(cookies) !== 'key') return apiError(403, 'forbidden', { need: 'key' });
	const app = getApp();
	const personId = params.personId ?? '';
	if (!isListed(app, personId)) return apiError(404, 'not_found');
	if (!app.people.setAdmin(personId, on, app.now())) return apiError(409, 'stale', { login: 'none' });
	let signedOutPhones = 0;
	if (on) {
		signedOutPhones = app.people.devicesOf(personId).length;
		app.people.signOutOthers(personId, '');
	}
	return apiOk({ admin: on, signedOutPhones });
};
