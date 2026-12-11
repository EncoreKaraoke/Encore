// GET /api/admin/metrics/failures?<the metrics filter>&cursor -> ApiOk<{ items: AttemptRow[]; next? }> (D-16, A-23
// "Show all"): the filtered failed and retried attempts, newest first, 50 a page; a song's newest attempt, when it
// failed, with what `fail.admin` names (§5). Admin only.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { failurePage } from '$lib/server/jobs/admin-metrics';
import { askedBy, metricsContext, metricsFilter } from '$lib/server/jobs/admin-metrics-request';
import { lastFailure } from '$lib/server/jobs/song-log';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const filter = metricsFilter(url, app.now());
	if (typeof filter === 'string') return adminError(400, filter);
	const ctx = metricsContext(app);
	const by = askedBy(app);
	// A waiting surprise's rows go entirely, as in A-24 and the time split: its title, and who asked, stay secret.
	const shown = app.attempts.finishedIn(filter).filter((a) => !ctx.hidden.has(a.mediaId));
	const page = failurePage(shown, url.searchParams.get('cursor'), ctx, (id) =>
		lastFailure(app.attempts.byMedia(id), by, ctx)
	);
	return page ? apiOk(page) : adminError(400, 'unknown cursor');
};
