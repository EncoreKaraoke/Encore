// D-46 PUT /api/admin/library/{mediaId}/lyrics { source?, offsetMs?, lines?: { index, text }[], rev? } (A-12)
// -> ApiOk<{ undo, lineCount, rev }>: pick where the words come from, edit lines (one past the end adds a line, an
// empty one drops it) or move every word, re-timed by a worker when the words change. `409 stale` when `rev` is not
// the song's (someone else saved first). Undo is `POST …/lyrics/undo` within 10 s. Admin only (D-03).
// See docs/SERVER.md#lyrics-fixes.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminVia, requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { readJsonRef, settleLyrics } from '$lib/server/media/admin-library-app';
import { LYRICS_UNDO_MS, LYRICS_UNDO_USE, applySave, lineCountOf, parseSave } from '$lib/server/media/admin-lyrics';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import type { LyricsSaveAnswer } from '$lib/contract';

export const PUT: RequestHandler = async ({ request, cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const save = parseSave(await readJsonBody(request));
	if (!save) return apiFail(400, 'bad_request');
	const m = app.mediaById.get(params.mediaId ?? '');
	if (!m || app.pendingDeletes.has(m.id)) return apiFail(404, 'not_found');

	const read = readJsonRef(app);
	// The admin need not have joined; when they have, the re-time is theirs in the job ledger.
	const singerId = app.singers.bySessionToken(cookies.get(SESSION_COOKIE))?.id;
	const done = await applySave(m, save, app, read, singerId);
	if ('status' in done)
		return done.status === 409
			? apiFail(409, 'stale', false, undefined, { reason: done.reason })
			: apiFail(
					done.status,
					done.status === 404 ? 'not_found' : 'bad_request',
					false,
					undefined,
					done.reason ? { reason: done.reason } : undefined
				);

	await settleLyrics(app, m, done.words, `admin:${adminVia(cookies)}`);
	const answer: LyricsSaveAnswer = {
		undo: app.signer.sign(LYRICS_UNDO_USE, { mediaId: m.id, ...done.inverse }, LYRICS_UNDO_MS),
		lineCount: await lineCountOf(m, read),
		rev: m.lyricsEditRev ?? 0
	};
	return apiOk(answer);
};
