// D-46 GET /api/admin/library/remake-bulk/preview -> ApiOk<RemakeGroup[]> (A-11): the songs made with an older stems
// model than the box's upgrade model, one group per model, largest first. Admin only (D-03).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { bulkRemakeGroups } from '$lib/server/media/admin-library-app';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	return apiOk(bulkRemakeGroups(getApp()).map(({ oldModel, count }) => ({ oldModel, count })));
};
