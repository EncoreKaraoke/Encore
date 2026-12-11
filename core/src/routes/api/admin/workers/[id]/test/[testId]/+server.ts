// D-15 B8 GET /api/admin/workers/{id}/test/{testId} -> WorkerTest. Admin only (D-03).
// shortcut: polled, until the admin socket (ENC-API-092) carries `admin.test` deltas.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';

export const GET: RequestHandler = async ({ cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const test = getApp().workerHub.tests.get(params.id ?? '', params.testId ?? '');
	return test ? apiOk(test) : apiFail(404, 'not_found');
};
