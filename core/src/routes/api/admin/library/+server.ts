// D-46 GET /api/admin/library?q=&show=all|problem|making|kept&cursor= -> ApiOk<LibraryPage> (A-11): every song on the
// box, 50 a page in title order, `total` over the filter. Admin only (D-03). See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { metricsContext } from '$lib/server/jobs/admin-metrics-request';
import { LIBRARY_SHOWS, libraryPage, offsetOf, type AdminLibraryDeps } from '$lib/server/media/admin-library';
import { songBytes } from '$lib/server/media/library-manage';
import { readSidecar } from '$lib/server/media/sidecar';
import { LyricsReports } from '$lib/server/songs/lyrics-reports';

function deps(app: ReturnType<typeof getApp>): AdminLibraryDeps {
	const openReports = new Map<string, number>();
	for (const r of new LyricsReports(app.db).listOpen())
		openReports.set(r.mediaId, (openReports.get(r.mediaId) ?? 0) + 1);
	const ctx = metricsContext(app);
	return {
		media: app.mediaById.values(),
		pending: (id) => app.pendingDeletes.has(id),
		hidden: ctx.hidden,
		asked: app.jobs.mediaWithChainJob(),
		outstanding: app.jobs.mediaWithOutstandingJob(),
		outstandingJob: (id) => app.jobs.findOutstandingForMedia(id),
		lastChainJob: (id) => app.jobs.lastChainJob(id),
		held: (job) => app.workerHub.held(job),
		attempts: (id) => app.attempts.byMedia(id),
		workerName: ctx.nameOf,
		openReports,
		kept: async (id) => (await readSidecar(id))?.library.keep === true,
		bytes: (m) => songBytes(m, app.mediaStore)
	};
}

export const GET: RequestHandler = async ({ cookies, url }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const show = LIBRARY_SHOWS.find((s) => s === (url.searchParams.get('show') ?? 'all'));
	const offset = offsetOf(url.searchParams.get('cursor'));
	if (!show || offset === null) return apiFail(400, 'bad_request');
	return apiOk(await libraryPage(deps(getApp()), { q: url.searchParams.get('q') ?? '', show, offset }));
};
