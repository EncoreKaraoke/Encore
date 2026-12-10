// D-13: PUT /api/room/checks/{id}/hidden { hidden } -> Skip for tonight, for the whole room. A box check: the host or
// an admin, whatever the locks (owner O2, DL-BLD-55). Any other check: anyone joined. tv and join: nobody. See
// docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { callerOf, hideForRoom, isAdmin, showForRoom } from '$lib/server/checks/http';
import { isBoxCheck, isCheckId, isHardCheck } from '$lib/contract';

export const PUT: RequestHandler = async ({ cookies, params, request }) => {
	const app = getApp();
	const by = callerOf(app, cookies);
	if (!by) return apiFail(401, 'not_joined');
	const id = params.id;
	if (!isCheckId(id)) return apiFail(404, 'not_found');
	if (isHardCheck(id)) return apiFail(403, 'forbidden');
	if (isBoxCheck(id) && app.rooms.host(app.activeRoomId)?.by.singerId !== by.singerId && !isAdmin(cookies))
		return apiFail(403, 'forbidden');
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const { hidden } = body;
	if (typeof hidden !== 'boolean') return apiFail(400, 'bad_request');
	if (hidden) await hideForRoom(app, id, by, app.now());
	else await showForRoom(app, id);
	return apiOk({});
};
