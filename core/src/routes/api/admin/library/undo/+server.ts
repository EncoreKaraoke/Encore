// POST /api/admin/library/undo (D-03, was /api/library/manage/undo) — { mediaId } -> cancels a pending library delete while its Undo window is open. Admin only. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const mediaId = requiredString(await readJsonBody(request), 'mediaId');
	if (!mediaId) return adminError(400, 'mediaId required');
	if (!app.pendingDeletes.undo(mediaId)) return adminError(410, 'too late; that song is gone');
	// Phones that re-read Library during the window come back to it.
	app.publish({ type: 'media:status', mediaId, status: 'ready', pct: 100 });
	return json({ ok: true });
};
