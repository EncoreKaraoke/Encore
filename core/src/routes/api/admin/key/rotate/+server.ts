// D-30 POST /api/admin/key/rotate: a new admin key. This browser stays signed in, every other key session is signed
// out, login sessions are untouched (DL-OWN-08), and the log gets a new Admin link line. 409 with ENCORE_ADMIN_TOKEN.
// The key session's alone (#3812): from a login it would sign the owner out of every key browser, keeping none.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { ADMIN_COOKIE, adminLinkLine } from '$lib/server/host-key';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { joinOrigin } from '$lib/server/public-origin';

export const POST: RequestHandler = async ({ cookies, request, url, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	if (locals.caller.adminVia !== 'key') return apiError(403, 'forbidden', { need: 'key' });
	const app = getApp();
	const key = app.hostKey.rotate(cookies.get(ADMIN_COOKIE));
	if (!key) return apiError(409, 'stale', { fixed: 'true' });
	console.log(adminLinkLine(joinOrigin(request, url, app.settings), key));
	return json({ ok: true, data: { rotated: true } });
};
