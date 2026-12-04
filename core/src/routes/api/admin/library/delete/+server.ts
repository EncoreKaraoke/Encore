// POST /api/admin/library/delete (D-03, was /api/library/manage/delete) — { mediaId } -> the song leaves Library now and its files go when the Undo window closes. A kept song must be un-kept first, and a song in tonight's queue waits for its turn. Host only. See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { requestDelete } from '$lib/server/media/library-manage';
import { DELETE_UNDO_MS } from '$lib/contract';

const REFUSED = {
	unknown: () => adminError(404, 'unknown media'),
	queued: () => adminError(409, "it's in tonight's queue; delete it after its turn", { reason: 'queued' }),
	kept: () => adminError(409, 'this song is kept; turn Keep off first', { reason: 'kept' })
} as const;

export const POST: RequestHandler = async ({ request, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const mediaId = requiredString(await readJsonBody(request), 'mediaId');
	if (!mediaId) return adminError(400, 'mediaId required');
	const result = await requestDelete(app, mediaId);
	if ('refused' in result) return REFUSED[result.refused]();

	// Phones re-read Library on `canceled`, so the song leaves every screen now; Undo sends `ready` back.
	app.publish({ type: 'media:status', mediaId, status: 'canceled', pct: 0 });
	// A library-folder file is never deleted, only Encore's copy of the karaoke.
	return json({ pending: true, undoMs: DELETE_UNDO_MS, libraryFile: result.media.source === 'local' });
};
