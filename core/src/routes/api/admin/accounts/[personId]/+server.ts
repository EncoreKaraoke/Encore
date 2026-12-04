// DELETE /api/admin/accounts/:personId — delete a kept person and everything theirs, after the Undo window.
// POST /api/admin/accounts/:personId/undo cancels it (./undo). Host only. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { accountDeletes } from '$lib/server/people/admin';
import { DELETE_UNDO_MS } from '$lib/contract';

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const personId = params.personId ?? '';
	if (!app.people.exists(personId)) return json({ error: 'unknown person' }, { status: 404 });
	accountDeletes(app).schedule(personId);
	return json({ pending: true, undoMs: DELETE_UNDO_MS });
};
