// GET /api/admin/metrics?from&to|days&worker&model&jobType -> ApiOk<Metrics> (D-16, A-23): how fast songs get made,
// where the time goes, by worker and model, daily trends and failures by cause, over the filtered attempts. Admin
// only; guests get no metrics. See docs/SERVER.md#processing-metrics.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { adminMetrics, madeIn } from '$lib/server/jobs/admin-metrics';
import { metricsContext, metricsFilter } from '$lib/server/jobs/admin-metrics-request';

const DAY_MS = 86_400_000;

export const GET: RequestHandler = async ({ url, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	const now = app.now();
	const filter = metricsFilter(url, now);
	if (typeof filter === 'string') return adminError(400, filter);
	const today = new Date(now);
	const madeSince = (fromMs: number) => madeIn(app.attempts.finishedIn({ fromMs, toMs: now + 1 }));
	return apiOk(
		adminMetrics(
			app.attempts.finishedIn(filter),
			filter,
			{
				today: madeSince(new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()),
				week: madeSince(now - 7 * DAY_MS)
			},
			metricsContext(app)
		)
	);
};
