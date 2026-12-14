// D-45 GET /api/admin/snapshot -> ApiOk<AdminSnapshot>: the admin channel's snapshot over HTTP, the server-side seed
// the admin shell renders from before its socket says hello. Admin only (D-03): 401 `not_joined` without a session.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminSnapshot } from '$lib/server/admin/snapshot';
import { apiFail, apiOk } from '$lib/server/http/api';
import { adminRefused } from '$lib/server/host-gate';
import { adminSessionOf, adminTokens } from '$lib/server/admin/session';
import { errorLine } from '$lib/error-report';

export const GET: RequestHandler = async ({ request, cookies, locals }) => {
	const app = getApp();
	const session = adminSessionOf(app, adminTokens(request.headers.get('cookie')));
	if (!session) return adminRefused({ cookies, locals });
	try {
		return apiOk(adminSnapshot(app, session));
	} catch (err) {
		console.error(`[core] admin snapshot failed: ${errorLine(err)}`);
		return apiFail(500, 'internal');
	}
};
