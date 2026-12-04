// D-14: POST /api/admin/needs-you/{id}/seen -> Mark as seen. An ask's item id is `ask-{checkId}`; marking it seen takes it
// out of Needs you and off the check. Admin only. See docs/SERVER.md#setup-checks.
// shortcut: asks are the only Needs-you items until D-45/D-46 add the rest and the `needs_you_seen` flag (and its undo).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { requireAdmin } from '$lib/server/host-gate';
import { askSeen } from '$lib/server/checks/http';
import { isCheckId } from '$lib/contract';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const id = params.id?.startsWith('ask-') ? params.id.slice(4) : null;
	if (!isCheckId(id) || !app.checks.marks.marks(app.activeRoomId).get(id)?.asked) return apiFail(404, 'not_found');
	await askSeen(app, id);
	return apiOk({});
};
