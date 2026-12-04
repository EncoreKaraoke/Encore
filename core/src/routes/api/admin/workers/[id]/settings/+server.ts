// D-15 B2, B3 (A-08): GET /api/admin/workers/{id}/settings -> ApiOk<WorkerSettings>; PUT a partial
// `{ stems?, align?, fetch?, does? }` over its overrides -> ApiOk<WorkerSettings>. Admin only (D-03). 404 for a worker
// never saved, 400 with `detail.field` for a field that cannot be saved as sent, 422 model_missing for a stems pick
// this worker did not report. See $lib/server/jobs/model-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { isRefusal, putWorkerSettings, workerSettings } from '$lib/server/jobs/model-settings';

const deps = () => {
	const app = getApp();
	return { settings: app.settings, savedWorkers: app.savedWorkers, workers: app.workers };
};

export const GET: RequestHandler = async ({ cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const view = workerSettings(deps(), params.id ?? '');
	return view ? apiOk(view) : apiFail(404, 'not_found');
};

export const PUT: RequestHandler = async ({ request, cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const body = await readJsonPatch(request);
	if (!body) return apiFail(400, 'bad_request');
	const result = putWorkerSettings(deps(), params.id ?? '', body);
	if (isRefusal(result))
		return apiFail(result.status, result.code, false, undefined, result.field ? { field: result.field } : undefined);
	return apiOk(result);
};
