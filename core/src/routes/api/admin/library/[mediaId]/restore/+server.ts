// D-46 POST /api/admin/library/{mediaId}/restore { undo } -> ApiOk<{}>: take back a delete inside its window;
// `410 undo_expired` once the files are going. Admin only (D-03). See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { LIBRARY_RESTORE_USE } from '$lib/server/media/admin-library';

export const POST: RequestHandler = async ({ request, cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	if (typeof body.undo !== 'string' || !body.undo) return apiFail(400, 'bad_request');
	const mediaId = params.mediaId ?? '';
	// Checked before the token is spent, so a late tap does not burn it for nothing.
	if (!app.pendingDeletes.has(mediaId)) return apiFail(410, 'undo_expired');
	const ok = app.signer.take<{ mediaId: string }>(body.undo, LIBRARY_RESTORE_USE, (t) => t.mediaId === mediaId);
	if (!ok || !app.pendingDeletes.undo(mediaId)) return apiFail(410, 'undo_expired');
	// Phones that re-read Library during the window come back to it.
	app.publish({ type: 'media:status', mediaId, status: 'ready', pct: 100 });
	return apiOk({});
};
