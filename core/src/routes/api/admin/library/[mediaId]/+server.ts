// D-46 /api/admin/library/{mediaId} (A-11, A-12). Admin only (D-03). See docs/SERVER.md#managing-the-library.
// GET (?lines=all) -> ApiOk<LibraryDetail>: the song, its lyrics as shown now, open reports and remake options.
// PATCH { title } -> ApiOk<{ title, was }>: the admin's name for the song, which no later parse overwrites; Undo is a
//   second PATCH with `was`.
// DELETE -> ApiOk<{ undo, undoMs }>: the song leaves Library now and its files go when the window closes; `restore`
//   takes the undo back. A repeat inside the window answers an undo again. A kept or queued song is `409 stale` with
//   `detail.reason`.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp, roomSyncOf } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { metricsContext } from '$lib/server/jobs/admin-metrics-request';
import { LIBRARY_RESTORE_USE, LIBRARY_TITLE_MAX } from '$lib/server/media/admin-library';
import { libraryDetailOf } from '$lib/server/media/admin-library-app';
import { readinessOf } from '$lib/server/media/readiness';
import { renameSong, requestDelete } from '$lib/server/media/library-manage';
import { DELETE_UNDO_MS, foldText, songDisplay, type LibraryDeleteAnswer } from '$lib/contract';

export const GET: RequestHandler = async ({ cookies, params, url }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const mediaId = params.mediaId ?? '';
	const m = app.mediaById.get(mediaId);
	// A waiting surprise is no admin's to see either (D-16's metrics never name one).
	if (!m || app.pendingDeletes.has(mediaId) || metricsContext(app).hidden.has(mediaId))
		return apiFail(404, 'not_found');
	return apiOk(await libraryDetailOf(app, m, url.searchParams.get('lines') === 'all'));
};

export const PATCH: RequestHandler = async ({ request, cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	// Folded as a screen name is: no control characters, one space between words (the #2549 review).
	const title = typeof body.title === 'string' ? foldText(body.title) : '';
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
	const answer = (): LibraryDeleteAnswer => ({
		undo: app.signer.sign(LIBRARY_RESTORE_USE, { mediaId }, app.pendingDeletes.windowMs),
		undoMs: DELETE_UNDO_MS
	});
	// A repeat inside the window (a retry after a lost reply) is the same delete: it answers an undo again rather
	// than 404, so the retry neither reads as a failure nor loses the only way back (XR-API-08). shortcut: the
	// repeat's undo is a full window's, not what is left of the first; restore still answers 410 once the files go.
	if (app.mediaById.has(mediaId) && app.pendingDeletes.has(mediaId)) return apiOk(answer());
	const result = await requestDelete(app, mediaId);
	if ('refused' in result)
		return result.refused === 'unknown'
			? apiFail(404, 'not_found')
			: apiFail(409, 'stale', false, undefined, { reason: result.refused });

	// Phones re-read Library on `canceled`, so the song leaves every screen now; a restore sends `ready` back.
	app.publish({ type: 'media:status', mediaId, status: 'canceled', pct: 0 });
	return apiOk(answer());
};
