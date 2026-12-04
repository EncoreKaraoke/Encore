// D-46 /api/admin/library/{mediaId} (A-11, A-12). Admin only (D-03). See docs/SERVER.md#managing-the-library.
// PATCH { title } -> ApiOk<{ title, was }>: the admin's name for the song, which no later parse overwrites; Undo is a
//   second PATCH with `was`.
// DELETE -> ApiOk<{ undo, undoMs }>: the song leaves Library now and its files go when the window closes; `restore`
//   takes the undo back. A kept or queued song is `409 stale` with `detail.reason`.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp, roomSyncOf } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { LIBRARY_RESTORE_USE, LIBRARY_TITLE_MAX } from '$lib/server/media/admin-library';
import { readinessOf } from '$lib/server/media/readiness';
import { renameSong, requestDelete } from '$lib/server/media/library-manage';
import { DELETE_UNDO_MS, songDisplay, type LibraryDeleteAnswer } from '$lib/contract';

export const PATCH: RequestHandler = async ({ request, cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	const title = typeof body.title === 'string' ? body.title.trim() : '';
	if (!title || title.length > LIBRARY_TITLE_MAX) return apiFail(400, 'bad_request');
	const mediaId = params.mediaId ?? '';
	const m = app.mediaById.get(mediaId);
	if (!m || app.pendingDeletes.has(mediaId)) return apiFail(404, 'not_found');

	const shown = songDisplay(m);
	const was = shown.title;
	await renameSong(m, { title, artist: shown.artist ?? m.artist ?? null }, (next) => app.media.upsert(next));
	// A ready song's true status makes every phone re-read Library; the sync carries the name to the TV and the queue.
	if (readinessOf(m) === 'ready') app.publish({ type: 'media:status', mediaId, status: 'ready', pct: 100 });
	app.publish(roomSyncOf(app));
	return apiOk({ title, was });
};

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const mediaId = params.mediaId ?? '';
	const result = await requestDelete(app, mediaId);
	if ('refused' in result)
		return result.refused === 'unknown'
			? apiFail(404, 'not_found')
			: apiFail(409, 'stale', false, undefined, { reason: result.refused });

	// Phones re-read Library on `canceled`, so the song leaves every screen now; a restore sends `ready` back.
	app.publish({ type: 'media:status', mediaId, status: 'canceled', pct: 0 });
	const answer: LibraryDeleteAnswer = {
		undo: app.signer.sign(LIBRARY_RESTORE_USE, { mediaId }, app.pendingDeletes.windowMs),
		undoMs: DELETE_UNDO_MS
	};
	return apiOk(answer);
};
