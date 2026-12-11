// D-15 B2, B3 (A-08): GET /api/admin/workers/{id}/settings -> ApiOk<WorkerSettings>; PUT a partial
// `{ stems?, align?, fetch?, does? }` over its overrides -> ApiOk<WorkerSettings>. Admin only (D-03). 404 for a worker
// never saved, 400 with `detail.field` for a field that cannot be saved as sent, 422 model_missing for a model this
// worker did not report or could not load (B7, its line in `detail.error`), 422 bad_request for a jobs-at-once change
// it refused. See $lib/server/jobs/model-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { depsOf, isRefusal, putWorkerSettings, refusalDetail, workerSettings } from '$lib/server/jobs/model-settings';

export const GET: RequestHandler = async ({ cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const view = workerSettings(depsOf(getApp()), params.id ?? '');
	return view ? apiOk(view) : apiFail(404, 'not_found');
};

export const PUT: RequestHandler = async ({ request, cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const body = await readJsonPatch(request);
	if (!body) return apiFail(400, 'bad_request');
	const result = await putWorkerSettings(depsOf(getApp()), params.id ?? '', body);
	if (isRefusal(result)) return apiFail(result.status, result.code, false, undefined, refusalDetail(result));
	return apiOk(result);
};
