// D-46 (A-15): GET /api/admin/sources -> ApiOk<SourcesInfo>: where songs and lyrics come from, whether a connected
// worker can fetch and align now, and the settings each worker runs with. Admin only. See docs/SERVER.md#box-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { sourcesOf } from '$lib/server/admin/box-settings';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	return apiOk(sourcesOf(getApp()));
};
