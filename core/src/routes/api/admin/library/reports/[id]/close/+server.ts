// D-29 / D-46 POST /api/admin/library/reports/{id}/close { reason: 'fixed' | 'not-a-problem' } -> ApiOk<{}>.
// Admin only (D-03). Reopen (Undo within 10 s) is D-46's.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminVia, requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { LyricsReports } from '$lib/server/songs/lyrics-reports';

export const POST: RequestHandler = async ({ request, cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const { reason } = await readJsonBody(request);
	if (reason !== 'fixed' && reason !== 'not-a-problem') return apiFail(400, 'bad_request');
	const app = getApp();
	const closed = new LyricsReports(app.db).close(params.id ?? '', reason, `admin:${adminVia(cookies)}`, app.now());
	return closed === 'ok' ? apiOk({}) : apiFail(404, 'not_found');
};
