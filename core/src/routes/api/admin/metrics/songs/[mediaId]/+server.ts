// D-16 GET /api/admin/metrics/songs/{mediaId} -> ApiOk<SongLog> (A-24): one song's processing log. 404 `not_found` for
// a song not in the library or a waiting surprise, which the client shows as S-03. Admin only.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { metricsContext } from '$lib/server/jobs/admin-metrics-request';
import { songLog } from '$lib/server/jobs/song-log';
import { songOf } from '$lib/server/realtime/room-snapshot';

export const GET: RequestHandler = async ({ cookies, params }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const log = songLog(
		{
			song: (id) => {
				const m = app.mediaById.get(id) ?? app.media.byId(id);
				return m ? songOf(m) : null;
			},
			attempts: (id) => app.attempts.byMedia(id),
			sung: (id) => app.playLog.forMedia(id, Number.MAX_SAFE_INTEGER).length,
			askedBy: (jobId) => {
				const singerId = app.jobs.byId(jobId)?.singerId;
				const singer = singerId ? app.singers.byId(singerId) : null;
				return singer ? { singerId: singer.id, name: singer.displayName } : null;
			},
			ctx: metricsContext(app)
		},
		params.mediaId ?? ''
	);
	return log ? apiOk(log) : apiFail(404, 'not_found');
};
