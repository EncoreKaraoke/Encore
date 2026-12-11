// D-46 GET /api/admin/sessions/count -> ApiOk<{ open }> (A-20): how many admin sessions are open, the caller's own
// included, and nothing about which phone each is ("Encore keeps when each started and ends, not which phone it is").
// A login session has no row (DL-OWN-08), so a caller signed in that way adds itself. Admin only.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminVia, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	return apiOk({ open: app.hostKey.openCount(app.now()) + (adminVia(cookies) === 'login' ? 1 : 0) });
};
