// D-29 / D-46 GET /api/admin/library/reports -> ApiOk<{ items: LyricsReportRow[] }>: A-11's inbox, open reports
// newest first. Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { LyricsReports } from '$lib/server/songs/lyrics-reports';

export const GET: RequestHandler = async ({ cookies }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	return apiOk({ items: new LyricsReports(getApp().db).listOpen() });
};
