// D-15 B1 PATCH /api/admin/workers/{id} {name} (1-24 chars, trimmed) and DELETE (Forget, refused 409 while it is
// online). Admin only (D-03). Forget's 10 s Undo is D-46's.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { WORKER_NAME_MAX } from '$lib/server/jobs/saved-workers';
import { codePoints } from '$lib/server/secret-text';

export const PATCH: RequestHandler = async ({ request, cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const { name } = await readJsonBody(request);
	const trimmed = typeof name === 'string' ? name.trim() : '';
	if (!trimmed || codePoints(trimmed) > WORKER_NAME_MAX) return apiFail(400, 'bad_request');
	return getApp().savedWorkers.rename(params.id ?? '', trimmed) ? apiOk({ name: trimmed }) : apiFail(404, 'not_found');
};

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const app = getApp();
	const id = params.id ?? '';
	if (!app.savedWorkers.get(id)) return apiFail(404, 'not_found');
	if (app.workers.get(id)) return apiFail(409, 'stale');
	app.savedWorkers.forget(id);
	// Its held remakes go to whichever worker routing picks, rather than wait for a worker that is gone (D-15 B9).
	if (app.jobs.unpinWorker(id) > 0) app.workerHub.dispatch();
	return apiOk({});
};
