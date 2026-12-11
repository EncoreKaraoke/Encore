// D-46 (A-14): POST /api/admin/network/check -> ApiOk<{ ok, at, error? }>: the box fetches its own join address, 5 s at
// most, and keeps the answer as NetworkInfo.lastCheck. Admin only. See docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { checkNetwork } from '$lib/server/admin/box-settings';

export const POST: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	return apiOk(await checkNetwork(getApp()));
};
