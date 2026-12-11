// D-16 GET /api/admin/metrics.csv?from&to|days&worker&model&jobType -> text/csv: the filtered attempts, one row each,
// with today's CSV_COLUMNS and formula escaping. The same filters and the same attempts as /api/admin/metrics, so the
// row count is its `n`. Admin only.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { attemptsCsv } from '$lib/server/jobs/metrics';
import { csvFileName, metricsContext, metricsFilter } from '$lib/server/jobs/admin-metrics-request';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const filter = metricsFilter(url, app.now());
	if (typeof filter === 'string') return adminError(400, filter);
	return new Response(attemptsCsv(app.attempts.finishedIn(filter), metricsContext(app).hidden), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${csvFileName(url, filter)}"`
		}
	});
};
