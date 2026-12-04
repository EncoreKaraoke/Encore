// POST /api/admin/accounts/:personId/merge { into } (D-03, was POST /api/admin/accounts/merge { from, into }): this
// kept person becomes `into`, in one transaction. Admin only. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { mergeAccounts } from '$lib/server/people/admin';

const REFUSED = {
	same: [400, 'bad_request'],
	unknown: [404, 'not_found'],
	pending: [409, 'stale']
} as const;

export const POST: RequestHandler = async ({ request, cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const into = requiredString(await readJsonBody(request), 'into');
	if (!into) return apiError(400, 'bad_request');
	const refused = mergeAccounts(getApp(), params.personId ?? '', into);
	if (refused) return apiError(REFUSED[refused][0], REFUSED[refused][1]);
	return json({ merged: true });
};
