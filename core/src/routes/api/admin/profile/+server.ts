// D-15 B2 (A-09): GET /api/admin/profile -> ApiOk<ProfileView>; PUT a partial ModelProfile -> ApiOk<{ profile }>.
// Admin only (D-03). A field that cannot be saved as sent is 400 with `detail.field`; a stems pick no connected worker
// reported is 422 model_missing. See $lib/server/jobs/model-settings and docs/SERVER.md#the-model-profile.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { isRefusal, profileView, putProfile } from '$lib/server/jobs/model-settings';

export const GET: RequestHandler = async ({ cookies }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const app = getApp();
	return apiOk(profileView({ settings: app.settings, savedWorkers: app.savedWorkers, workers: app.workers }));
};

export const PUT: RequestHandler = async ({ request, cookies }) => {
	const notAdmin = requireAdmin(cookies);
	if (notAdmin) return notAdmin;
	const body = await readJsonPatch(request);
	if (!body) return apiFail(400, 'bad_request');
	const app = getApp();
	const result = putProfile({ settings: app.settings, savedWorkers: app.savedWorkers, workers: app.workers }, body);
	if (isRefusal(result))
		return apiFail(result.status, result.code, false, undefined, result.field ? { field: result.field } : undefined);
	// Every phone renders from the effective settings; new jobs read the profile at their dispatch.
	app.publish({ type: 'settings:changed', settings: app.settings.getEffective(app.activeRoomId) });
	return apiOk(result);
};
