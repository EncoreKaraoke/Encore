// D-48 (A-25): PUT /api/admin/tv-extras/{key} { enabled } -> ApiOk<{ state }>. Either way it clears that extra's
// auto-off: switching it on is "Turn it back on to try again". Admin only. See docs/SERVER.md#tv-extras.
import { json, type RequestHandler } from '@sveltejs/kit';
import type { ApiOk, TvExtraState } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { isKey, isListed, tvExtrasOf } from '$lib/server/tv-extras';

export const PUT: RequestHandler = async ({ cookies, params, request, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const key = params.key ?? '';
	// A-25 §5: an unlisted key (`music-video-bg`) is refused, so a stale page can't switch it on; an unknown one is 404.
	if (!isListed(key)) return isKey(key) ? apiFail(403, 'forbidden') : apiFail(404, 'not_found');
	const body = await readJsonPatch(request);
	if (!body || typeof body.enabled !== 'boolean' || Object.keys(body).length !== 1) return apiFail(400, 'bad_request');
	const extras = tvExtrasOf(getApp());
	let state: TvExtraState;
	try {
		state = extras.set(key, body.enabled);
	} catch (err) {
		console.error(`[core] tv extras: the settings write failed (${(err as Error).name})`);
		return apiFail(500, 'internal', true);
	}
	// D-48: every TV hears its new effective map as `tv.extras` (diffTv) on the room's next broadcast, sent now.
	getApp().outbox.roomChanged();
	return json({ ok: true, rev: extras.rev, data: { state } } satisfies ApiOk<{ state: TvExtraState }>);
};
