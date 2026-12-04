// POST /api/admin/accounts/:personId/reset-code (D-03, was POST /api/host/people/reset-code): a one-time code, valid
// 15 minutes, that lets a person with a saved account set a new password. Admin only. The code is in this response
// alone, never stored or logged in plain. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { issueResetCode } from '$lib/server/people/accounts';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const personId = params.personId ?? '';
	if (!app.people.exists(personId)) return apiError(404, 'not_found');
	const issued = issueResetCode(app, personId);
	if (!issued) return apiError(409, 'stale', { login: 'none' });
	return json(issued, { headers: { 'cache-control': 'no-store' } });
};
