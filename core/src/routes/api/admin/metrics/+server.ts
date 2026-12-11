// GET /api/admin/metrics?from&to|days&worker&model&jobType -> ApiOk<Metrics> (D-16, A-23): how fast songs get made,
// where the time goes, by worker and model, daily trends and failures by cause, over the filtered attempts. Admin
// only; guests get no metrics. See docs/SERVER.md#processing-metrics.
import type { RequestHandler } from '@sveltejs/kit';
import type { JobAttempt } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { adminMetrics, madeIn } from '$lib/server/jobs/admin-metrics';
import { metricsContext, metricsFilter } from '$lib/server/jobs/admin-metrics-request';

const DAY_MS = 86_400_000;

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const now = app.now();
	const filter = metricsFilter(url, now);
	if (typeof filter === 'string') return adminError(400, filter);
	const today = new Date(now);
	// A song's outcome is its whole process's, not the window's rows (#4782).
	const runsOf = (rows: JobAttempt[], toMs: number) =>
		app.attempts.ofProcesses([...new Set(rows.map((a) => a.processingId))], toMs);
	const madeSince = (fromMs: number) => {
		const rows = app.attempts.finishedIn({ fromMs, toMs: now + 1 });
		return madeIn(rows, runsOf(rows, now + 1));
	};
	const rows = app.attempts.finishedIn(filter);
	return apiOk(
		adminMetrics(
			rows,
			runsOf(rows, filter.toMs),
			filter,
			{
				today: madeSince(new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()),
				week: madeSince(now - 7 * DAY_MS),
				// A quiet range on a box that has made songs is "No jobs match", not the fresh box's "No songs made yet".
				fresh: rows.length === 0 && !app.attempts.anySealed()
			},
			metricsContext(app)
		)
	);
};
