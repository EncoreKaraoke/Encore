// D-15 B2 (A-09): GET /api/admin/profile -> ApiOk<ProfileView>; PUT a partial ModelProfile -> ApiOk<{ profile }>.
// Admin only (D-03). A field that cannot be saved as sent is 400 with `detail.field`; a model no connected worker
// reported, or one a worker could not load, is 422 model_missing (the load's line in `detail.error`); a jobs-at-once
// change a worker refused is 422 bad_request. See $lib/server/jobs/model-settings and docs/SERVER.md#the-model-profile.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { depsOf, isRefusal, profileView, putProfile, refusalDetail } from '$lib/server/jobs/model-settings';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	return apiOk(profileView(depsOf(getApp())));
};

export const PUT: RequestHandler = async ({ request, cookies, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const body = await readJsonPatch(request);
	if (!body) return apiFail(400, 'bad_request');
	const app = getApp();
	const result = await putProfile(depsOf(app), body);
	if (isRefusal(result)) return apiFail(result.status, result.code, false, undefined, refusalDetail(result));
	// Every phone renders from the effective settings; new jobs read the profile at their dispatch.
	app.publish({ type: 'settings:changed', settings: app.settings.getEffective(app.activeRoomId) });
	return apiOk(result);
};
