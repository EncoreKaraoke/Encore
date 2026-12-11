// D-14/D-46: POST /api/admin/needs-you/{id}/seen -> Mark as seen, and DELETE, its Undo within 10 s (410 undo_expired
// after). An ask's item id is `ask-{checkId}`; seen, it stays in Needs you with `seen` set, and the phone keeps
// "Asked …" until the check reports Ready. Admin only. See docs/SERVER.md#setup-checks.
// shortcut: asks are the only Needs-you items that can be marked seen until D-45 adds the rest.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { requireAdmin } from '$lib/server/host-gate';
import { callerOf } from '$lib/server/checks/http';
import { markSeen, unmarkSeen } from '$lib/server/admin/needs-you-seen';
import { isCheckId } from '$lib/contract';

/** The ask's item id when that ask is open, else null. */
function openAsk(app: ReturnType<typeof getApp>, itemId: string | undefined): string | null {
	const id = itemId?.startsWith('ask-') ? itemId.slice(4) : null;
	return isCheckId(id) && app.checks.marks.marks(app.activeRoomId).get(id)?.asked ? itemId! : null;
}

export const POST: RequestHandler = async ({ cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const item = openAsk(app, params.id);
	if (!item) return apiFail(404, 'not_found');
	markSeen(app.db, item, callerOf(app, cookies)?.singerId ?? null, app.now());
	return apiOk({});
};

export const DELETE: RequestHandler = async ({ cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const item = openAsk(app, params.id);
	if (!item) return apiFail(404, 'not_found');
	const r = unmarkSeen(app.db, item, app.now());
	return r === 'ok' ? apiOk({}) : r === 'expired' ? apiFail(410, 'undo_expired') : apiFail(404, 'not_found');
};
