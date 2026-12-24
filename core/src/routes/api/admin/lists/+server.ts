// #6103: GET /api/admin/lists -> ApiOk<AdminListProvider[]>: every outside-list provider, whether it is on, whether
// its key is set (never the key), and its last failure. PUT { id, on } -> the same list. Admin only, like every
// box setting; every provider is off until an admin turns it on. See docs/SERVER.md#outside-lists.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { listsOf } from '$lib/server/lists/service';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	return apiOk(listsOf(getApp()).admin());
};

export const PUT: RequestHandler = async ({ request, cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const body = await readJsonPatch(request);
	const keys = body ? Object.keys(body).sort().join(',') : '';
	if (!body || keys !== 'id,on' || typeof body.id !== 'string' || typeof body.on !== 'boolean')
		return apiError(400, 'bad_request');
	const lists = listsOf(getApp());
	if (!lists.setOn(body.id, body.on)) return apiError(404, 'not_found');
	return apiOk(lists.admin());
};
