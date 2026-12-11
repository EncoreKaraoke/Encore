// D-46 POST /api/admin/library/{mediaId}/lyrics/undo { undo } -> ApiOk<{}>: put back what one lyrics save changed,
// words and nudge, within 10 s of it (a stored inverse, kind (b)); `410 undo_expired` after, `409 stale` when the
// lyrics changed again since. Admin only (D-03). See docs/SERVER.md#lyrics-fixes.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminVia, joinedSingerId, requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { clampLyricsOffsetMs } from '$lib/contract';
import { dropRestored, newestKept, requestLyricsUndo } from '$lib/server/jobs/lyrics-edit';
import { adminSong, settleLyrics } from '$lib/server/media/admin-library-app';
import { LYRICS_UNDO_USE } from '$lib/server/media/admin-lyrics';

interface Inverse {
	mediaId: string;
	rev: number;
	words: boolean;
	offsetMs?: number;
}

export const POST: RequestHandler = async ({ request, cookies, params, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	if (typeof body.undo !== 'string' || !body.undo) return apiFail(400, 'bad_request');
	const mediaId = params.mediaId ?? '';
	// A song in its delete Undo window, or a waiting surprise, is gone, as the lyrics PUT reads it (#5036).
	const m = adminSong(app, mediaId);
	if (!m) return apiFail(404, 'not_found');
	const inverse = app.signer.take<Inverse>(body.undo, LYRICS_UNDO_USE, (t) => t.mediaId === mediaId);
	if (!inverse) return apiFail(410, 'undo_expired');
	if ((m.lyricsEditRev ?? 0) !== inverse.rev) return apiFail(409, 'stale');

	let words;
	let dropped: Promise<unknown> | undefined;
	if (inverse.words) {
		const previous = await newestKept(mediaId);
		const r = requestLyricsUndo(mediaId, inverse.rev, previous, app, joinedSingerId(cookies));
		if (typeof r === 'string') return apiFail(409, 'stale', false, undefined, { reason: r });
		words = r;
		// Same tick as the change, so no other change's history write can land between them.
		dropped = dropRestored(mediaId, previous!);
	}
	if (inverse.offsetMs !== undefined) m.lyricsOffsetMs = clampLyricsOffsetMs(inverse.offsetMs);
	await settleLyrics(app, m, words, `admin:${adminVia(cookies)}`);
	await dropped;
	return apiOk({});
};
