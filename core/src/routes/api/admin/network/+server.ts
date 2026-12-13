// D-46 (A-14): GET /api/admin/network -> ApiOk<NetworkInfo>; PUT { joinOrigin } -> ApiOk<NetworkInfo> (Undo = a second
// PUT with the old origin); DELETE -> ApiOk<NetworkInfo>, the kept proxy address forgotten. Admin only. A body that is
// not one origin is 400; `''` clears the saved address.
// shortcut: D-46 refuses an origin not in `options`, but any well-formed origin is taken: a proxy address is typed in,
// so it is in no list before it is saved. Upgrade when the proxy address has its own field. A saved proxy address stays
// in `options` once another is picked (#4899), until DELETE forgets it. See docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { forgetProxyOrigin, networkOf, parseJoinOrigin, setJoinOrigin } from '$lib/server/admin/box-settings';

export const GET: RequestHandler = async ({ cookies, locals, url }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	return apiOk(networkOf(getApp(), url));
};

export const PUT: RequestHandler = async ({ request, cookies, locals, url }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const joinOrigin = parseJoinOrigin(await readJsonPatch(request));
	if (joinOrigin === null) return apiFail(400, 'bad_request');
	const app = getApp();
	setJoinOrigin(app, joinOrigin);
	app.publish({ type: 'settings:changed', settings: app.settings.getEffective(app.activeRoomId) });
	return apiOk(networkOf(app, url));
};

/** DELETE: forget the kept proxy address (it leaves `options`); `409 stale` while it is the join address. */
export const DELETE: RequestHandler = async ({ cookies, locals, url }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	if (!forgetProxyOrigin(app)) return apiFail(409, 'stale');
	return apiOk(networkOf(app, url));
};
