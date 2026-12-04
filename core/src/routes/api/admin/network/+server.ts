// D-46 (A-14): GET /api/admin/network -> ApiOk<NetworkInfo>; PUT { joinOrigin } -> ApiOk<NetworkInfo> (Undo = a second
// PUT with the old origin). Admin only. A body that is not one origin is 400; `''` clears the saved address.
// shortcut: D-46 refuses an origin not in `options`, but the old Server page still types its own address, so any
// well-formed origin is taken until A-14's switch PR deletes that page. See docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { networkOf, parseJoinOrigin } from '$lib/server/admin/box-settings';

export const GET: RequestHandler = async ({ cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	return apiOk(networkOf(getApp()));
};

export const PUT: RequestHandler = async ({ request, cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const joinOrigin = parseJoinOrigin(await readJsonPatch(request));
	if (joinOrigin === null) return apiFail(400, 'bad_request');
	const app = getApp();
	app.settings.setGlobal({ joinOrigin });
	app.publish({ type: 'settings:changed', settings: app.settings.getEffective(app.activeRoomId) });
	return apiOk(networkOf(app));
};
