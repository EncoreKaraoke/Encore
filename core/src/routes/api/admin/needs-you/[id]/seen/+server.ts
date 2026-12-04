// D-14: POST /api/admin/needs-you/{id}/seen -> Mark as seen, so the item leaves Needs you; DELETE is its Undo, within
// 10 s (D-46, `410 undo_expired` after). Admin only. Only asks are Needs you items so far (ENC-API-092 adds the rest).
// See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminVia, requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { askItemId, UNSEE_WINDOW_MS } from '$lib/server/checks/needs-you';
import { BOX_CHECKS } from '$lib/contract';

/** Is `id` an open ask in the served room? */
function isAsk(id: string): boolean {
	const app = getApp();
	const marks = app.checks.marks.marks(app.activeRoomId);
	return BOX_CHECKS.some((c) => askItemId(c) === id && marks.get(c)?.asked !== undefined);
}

export const POST: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	if (!isAsk(params.id!)) return apiFail(404, 'not_found');
	const app = getApp();
	app.checks.seen.see(params.id!, app.now(), adminVia(cookies));
	return apiOk({});
};

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const at = app.checks.seen.seenAt(params.id!);
	if (at === undefined || !isAsk(params.id!)) return apiFail(404, 'not_found');
	if (app.now() - at > UNSEE_WINDOW_MS) return apiFail(410, 'undo_expired');
	app.checks.seen.unsee(params.id!);
	return apiOk({});
};
