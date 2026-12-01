// DELETE /api/admin/accounts/:personId — delete a kept person and everything theirs, after the Undo window.
// POST /api/admin/accounts/:personId/undo cancels it (./undo). Host only. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';
import { accountDeletes } from '$lib/server/people/admin';
import { DELETE_UNDO_MS } from '$lib/contract';

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	if (!can({ host: isHost(cookies) }, 'people:reset'))
		return json({ error: 'only the host can delete an account' }, { status: 403 });
	const app = getApp();
	const personId = params.personId ?? '';
	if (!app.people.exists(personId)) return json({ error: 'unknown person' }, { status: 404 });
	accountDeletes(app).schedule(personId);
	return json({ pending: true, undoMs: DELETE_UNDO_MS });
};
