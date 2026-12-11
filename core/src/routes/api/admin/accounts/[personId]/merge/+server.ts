// D-46 POST /api/admin/accounts/{personId}/merge { into } -> ApiOk<{ undo, undoMs, into }>: this kept person becomes
// `into`, in one transaction, once the 10 s Undo window is over (POST ../undo). 409 duplicate for one person, 404 for
// an unknown one, 409 stale while either side has a delete or merge waiting. Admin only; with an admin login on either
// side, the key's own session (403 forbidden, `detail.need: 'key'`). See
// docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminVia, apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import {
	ACCOUNT_UNDO_MS,
	ACCOUNT_UNDO_USE,
	accountMerges,
	mergeAccounts,
	type AccountUndo
} from '$lib/server/people/admin';

const REFUSED = {
	same: [409, 'duplicate'],
	unknown: [404, 'not_found'],
	pending: [409, 'stale']
} as const;

export const POST: RequestHandler = async ({ request, cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const body = await readJsonBody(request);
	if (!body) return apiError(400, 'bad_request');
	const into = requiredString(body, 'into');
	if (!into) return apiError(400, 'bad_request');
	const app = getApp();
	const personId = params.personId ?? '';
	// #4529: a merge can carry an admin login to other phones, so like giving admin it needs the key's own session.
	if (adminVia(cookies) !== 'key' && [personId, into].some((id) => app.people.loginOf(id)?.admin))
		return apiError(403, 'forbidden', { need: 'key' });
	const refused = mergeAccounts(app, personId, into);
	if (refused) return apiError(REFUSED[refused][0], REFUSED[refused][1]);
	// Good for the hold's whole window, grace included, so an Undo tapped as the toast closes still lands (#3835).
	const ttl = accountMerges(app).windowMs;
	const undo = app.signer.sign(ACCOUNT_UNDO_USE, { id: personId, kind: 'merge' } satisfies AccountUndo, ttl);
	return apiOk({ undo, undoMs: ACCOUNT_UNDO_MS, into });
};
