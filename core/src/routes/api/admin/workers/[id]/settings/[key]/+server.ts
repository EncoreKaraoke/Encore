// D-15 B2 (A-08 Reset): DELETE /api/admin/workers/{id}/settings/{jobType}.{field} -> ApiOk<WorkerSettings>, the worker
// back on the profile's value for that field. Admin only (D-03). 404 for a worker never saved, 400 for a key that names
// no override field. See $lib/server/jobs/model-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { isRefusal, resetWorkerField } from '$lib/server/jobs/model-settings';

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const app = getApp();
	const deps = { settings: app.settings, savedWorkers: app.savedWorkers, workers: app.workers };
	const result = resetWorkerField(deps, params.id ?? '', params.key ?? '');
	if (isRefusal(result))
		return apiFail(result.status, result.code, false, undefined, result.field ? { field: result.field } : undefined);
	return apiOk(result);
};
