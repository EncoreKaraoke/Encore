// D-15 B1 GET /api/admin/workers -> ApiOk<Worker[]>: every saved worker, offline ones included. Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { listWorkers } from '$lib/server/jobs/saved-workers';
import { routedSettings } from '$lib/server/admin/snapshot';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const app = getApp();
	const busy = new Set(app.jobs.listByStatus('assigned', 'running').map((j) => j.workerId ?? ''));
	return apiOk(listWorkers(app.savedWorkers, app.workers, busy, routedSettings(app)));
};
