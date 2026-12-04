// D-16 GET /api/admin/metrics.csv?from&to|days&worker&model&jobType -> text/csv: the filtered attempts, one row each,
// with today's CSV_COLUMNS and formula escaping. The same filters and the same attempts as /api/admin/metrics, so the
// row count is its `n`. Admin only. shortcut: /api/metrics?format=csv stays for the old /metrics page until A-23.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { attemptsCsv } from '$lib/server/jobs/metrics';
import { metricsFilter } from '$lib/server/jobs/admin-metrics-request';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const filter = metricsFilter(url, app.now());
	if (typeof filter === 'string') return adminError(400, filter);
	const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
	return new Response(attemptsCsv(app.attempts.finishedIn(filter)), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="encore-attempts-${day(filter.fromMs)}-${day(filter.toMs)}.csv"`
		}
	});
};
