// D-46 (A-16): GET /api/admin/rules -> ApiOk<Rules>; PUT Partial<{ perSinger, maxPhones, upgrade }> -> ApiOk<Rules>.
// Admin only. A body with any other key, or a value out of its range, is 400; `maxPhones` while ENCORE_MAX_PHONES sets
// it is 403 forbidden (R7). `upgrade` is the model profile's `stems.autoUpgrade`, saved through the profile's own
// rules. See docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { parseRulesPatch, rulesOf } from '$lib/server/admin/box-settings';
import { maxPhonesFromEnv } from '$lib/server/singers/join';
import { depsOf, isRefusal, putProfile, refusalDetail } from '$lib/server/jobs/model-settings';
import { errorLine } from '$lib/error-report';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	return apiOk(rulesOf(getApp()));
};

export const PUT: RequestHandler = async ({ request, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const patch = parseRulesPatch(await readJsonPatch(request));
	if (!patch) return apiFail(400, 'bad_request');
	if (patch.maxPhones !== undefined && maxPhonesFromEnv() !== null)
		return apiFail(403, 'forbidden', false, undefined, { env: 'ENCORE_MAX_PHONES' });
	const app = getApp();
	// All or nothing (#2575): the profile and the global settings are two saves, so a failure in either puts both back.
	const beforeProfile = app.settings.getProfile();
	const beforeGlobal = app.settings.getGlobal();
	try {
		if (patch.upgrade !== undefined) {
			const saved = await putProfile(depsOf(app), { stems: { autoUpgrade: patch.upgrade } });
			if (isRefusal(saved)) return apiFail(saved.status, saved.code, false, undefined, refusalDetail(saved));
		}
		if (patch.perSinger !== undefined || patch.maxPhones !== undefined)
			app.settings.setGlobal({
				...(patch.perSinger !== undefined ? { maxProcessesPerSinger: patch.perSinger } : {}),
				...(patch.maxPhones !== undefined ? { maxPhones: patch.maxPhones } : {})
			});
	} catch (err) {
		console.error(`[core] admin rules save failed, put back: ${errorLine(err)}`);
		app.settings.setProfile(beforeProfile);
		app.settings.setGlobal({
			maxProcessesPerSinger: beforeGlobal.maxProcessesPerSinger,
			maxPhones: beforeGlobal.maxPhones
		});
		return apiFail(500, 'internal');
	}
	app.publish({ type: 'settings:changed', settings: app.settings.getEffective(app.activeRoomId) });
	return apiOk(rulesOf(app));
};
