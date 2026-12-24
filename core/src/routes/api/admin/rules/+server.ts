// D-46 (A-16): GET /api/admin/rules -> ApiOk<Rules>; PUT Partial<{ perSinger, maxPhones, upgrade }> -> ApiOk<Rules>.
// Admin only. A body with any other key, or a value out of its range, is 400; `maxPhones` while ENCORE_MAX_PHONES sets
// it is 403 forbidden (R7); a `perSinger` below the room's Songs in queue (any but 0 while that is No limit) is 409 below_queue_limit (NG-071).
// `upgrade` is the model profile's `stems.autoUpgrade`, saved through the profile's own rules. See
// docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { parseRulesPatch, queueFloorOf, rulesOf } from '$lib/server/admin/box-settings';
import { maxPhonesFromEnv } from '$lib/server/singers/join';
import { depsOf, isRefusal, putRules, refusalDetail } from '$lib/server/jobs/model-settings';
import { errorLine } from '$lib/error-report';
import { queueOverCap } from '$lib/contract';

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
	// NG-071 (5): Processing at once never goes below the room's Songs in queue; while that is No limit, only 0 fits.
	const floor = queueFloorOf(app);
	if (patch.perSinger !== undefined && queueOverCap(patch.perSinger, floor))
		return apiFail(409, 'below_queue_limit', false, undefined, { floor: floor === null ? 'none' : String(floor) });
	const global = {
		...(patch.perSinger !== undefined ? { maxProcessesPerSinger: patch.perSinger } : {}),
		...(patch.maxPhones !== undefined ? { maxPhones: patch.maxPhones } : {})
	};
	try {
		// All or nothing (#2575, #5458): one transaction, so a failing write saves neither.
		const saved = await putRules(depsOf(app), app.settings, {
			...(patch.upgrade !== undefined ? { profile: { stems: { autoUpgrade: patch.upgrade } } } : {}),
			...(Object.keys(global).length ? { global } : {})
		});
		if (isRefusal(saved)) return apiFail(saved.status, saved.code, false, undefined, refusalDetail(saved));
	} catch (err) {
		console.error(`[core] admin rules save failed, nothing saved: ${errorLine(err)}`);
		return apiFail(500, 'internal');
	}
	app.publish({ type: 'settings:changed', settings: app.settings.getEffective(app.activeRoomId) });
	return apiOk(rulesOf(app));
};
