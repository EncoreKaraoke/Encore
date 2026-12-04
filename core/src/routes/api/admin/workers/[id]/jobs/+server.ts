// D-46 GET /api/admin/workers/{id}/jobs?limit=10 (max 50) -> ApiOk<{ items: AttemptRow[] }>: one worker's finished
// attempts, newest first, every outcome (A-07's job list). A waiting surprise's song is left out, as the metrics
// leave it out. 404 for a worker never saved and not connected. Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { metricsContext } from '$lib/server/jobs/admin-metrics-request';
import { attemptRow } from '$lib/server/jobs/admin-metrics';

const LIMIT = 10;
const LIMIT_MAX = 50;

export const GET: RequestHandler = async ({ cookies, params, url }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const raw = url.searchParams.get('limit');
	const limit = raw === null ? LIMIT : Number(raw);
	if (!Number.isInteger(limit) || limit < 1 || limit > LIMIT_MAX) return apiFail(400, 'bad_request');
	const app = getApp();
	const id = params.id ?? '';
	if (!app.savedWorkers.get(id) && !app.workers.get(id)) return apiFail(404, 'not_found');
	const ctx = metricsContext(app);
	const items = app.attempts
		.finishedIn({ fromMs: 0, toMs: Number.MAX_SAFE_INTEGER, workerId: id }, limit + ctx.hidden.size)
		.filter((a) => !ctx.hidden.has(a.mediaId))
		.slice(0, limit)
		.map((a) => attemptRow(a, ctx));
	return apiOk({ items });
};
