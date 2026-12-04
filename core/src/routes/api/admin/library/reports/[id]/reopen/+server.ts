// D-46 POST /api/admin/library/reports/{id}/reopen -> ApiOk<{}>: the Undo of a close, within 10 s of it (a stored
// inverse, kind (b)); `410 undo_expired` after, `404 not_found` for a report never closed or whose song is gone.
// Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { LyricsReports } from '$lib/server/songs/lyrics-reports';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const app = getApp();
	const out = new LyricsReports(app.db).reopen(params.id ?? '', app.now(), (id) => app.mediaById.has(id));
	if (out === 'expired') return apiFail(410, 'undo_expired');
	if (out === 'stale') return apiFail(409, 'stale');
	return out === 'ok' ? apiOk({}) : apiFail(404, 'not_found');
};
