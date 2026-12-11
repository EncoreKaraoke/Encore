// D-46 POST /api/admin/accounts/{personId}/reset-code -> ApiOk<{ code, expiresAt }>: a one-time 8-character code,
// valid 15 minutes, that lets a person with a saved account set a new password. 409 stale (`detail.login: 'none'`)
// for a person with no login. Admin only. The code is in this response alone, never stored or logged in plain. See
// docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { issueResetCode } from '$lib/server/people/accounts';
import { isListed } from '$lib/server/people/admin';

export const POST: RequestHandler = async ({ cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const personId = params.personId ?? '';
	if (!isListed(app, personId)) return apiError(404, 'not_found');
	const issued = issueResetCode(app, personId);
	if (!issued) return apiError(409, 'stale', { login: 'none' });
	const res = apiOk({ code: issued.code, expiresAt: new Date(issued.expiresAt).toISOString() });
	res.headers.set('cache-control', 'no-store');
	return res;
};
