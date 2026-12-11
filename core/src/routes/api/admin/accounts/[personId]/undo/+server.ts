// D-46 POST /api/admin/accounts/{personId}/undo { undo } -> ApiOk<{}>: the one inverse of a pending delete and a
// pending merge, inside its 10 s window; 410 undo_expired after, or for a token not for this person. Admin only.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { ACCOUNT_UNDO_USE, accountDeletes, undoMerge, type AccountUndo } from '$lib/server/people/admin';

export const POST: RequestHandler = async ({ request, cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonBody(request);
	if (!body) return apiError(400, 'bad_request');
	const { undo } = body;
	if (typeof undo !== 'string') return apiError(400, 'bad_request');
	const app = getApp();
	const personId = params.personId ?? '';
	const t = app.signer.take<AccountUndo>(undo, ACCOUNT_UNDO_USE, (d) => d.id === personId);
	const undone = t && (t.kind === 'delete' ? accountDeletes(app).undo(personId) : undoMerge(app, personId));
	return undone ? apiOk({}) : apiError(410, 'undo_expired');
};
