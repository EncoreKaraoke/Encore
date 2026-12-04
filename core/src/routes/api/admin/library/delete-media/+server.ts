// POST /api/admin/library/delete-media (D-03, was /api/delete-media) — { mediaId } -> hard-delete a song from the library ENTIRELY: cancels any in-flight process, removes every queue entry (skipping to the next singer if it was playing), unlinks the sidecar FIRST then audio + derived, drops the index row + tags, and broadcasts. Order is enforced in deleteMediaEntirely; this route is the thin HTTP seam beside /api/process that the admin dashboard calls.
// Host only (docs/SERVER.md#the-host-key).
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp, deleteSongNow } from '$lib/server/app';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	// The host need not have joined; the delete itself does not depend on who asked.
	const singer = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));

	const mediaId = requiredString(await readJsonBody(request), 'mediaId');
	if (!mediaId) return adminError(400, 'mediaId required');

	const result = deleteSongNow(app, mediaId, singer?.id);

	// Unknown media: nothing was deleted. 404 so the dashboard can tell "already gone" from "done".
	if (!result.deleted) return adminError(404, 'unknown media');

	return json({
		deleted: true,
		wasPlaying: result.wasPlaying,
		removedEntries: result.removedEntries
	});
};
