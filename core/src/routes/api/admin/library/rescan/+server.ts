// D-46 POST /api/admin/library/rescan -> ApiOk<{ found, skipped }> (A-11 "Look for new files"): scan the library folder
// again, as boot does; `found` counts the files new since the last look, `skipped` names the ones it could not read.
// Admin only (D-03).
// See docs/SERVER.md#managing-the-library.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';

export const POST: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	await app.rescanLibrary();
	return apiOk({ found: app.localLibrary.addedSinceLastLook(), skipped: app.localLibrary.skipped() });
};
