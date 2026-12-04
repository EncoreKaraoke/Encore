// D-46 POST /api/admin/library/rescan -> ApiOk<{ found }> (A-11 "Look for new files"): scan the library folder again,
// as boot does; `found` counts the files new since the last look. Admin only (D-03).
// See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';

export const POST: RequestHandler = async ({ cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const app = getApp();
	await app.rescanLibrary();
	return apiOk({ found: app.localLibrary.addedSinceLastLook() });
};
