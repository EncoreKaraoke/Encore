// D-15 B8 POST /api/admin/workers/{id}/test -> { testId }. Admin only (D-03). 404 for a worker not connected, 409 stale
// while a test of it runs (`detail.testId`, the running one), or (`detail.reason: 'busy'`, retryable) while it makes a song for the room. Read it back at
// GET …/test/{testId}. See docs/SERVER.md#test-this-worker.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';

export const POST: RequestHandler = async ({ cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const started = getApp().workerHub.tests.start(params.id ?? '');
	if (started === 'offline') return apiFail(404, 'not_found');
	if (started === 'busy') return apiFail(409, 'stale', true, undefined, { reason: 'busy' });
	// The running test's id, so a second admin follows it (A-10 §11).
	if ('running' in started) return apiFail(409, 'stale', false, undefined, { testId: started.running });
	return apiOk(started);
};
