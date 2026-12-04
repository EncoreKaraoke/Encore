// D-03 DELETE /api/admin/sessions: sign out every admin-key session, this browser's included. A login with the admin
// flag is not a key session and stays. See docs/SERVER.md#the-host-key.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { ADMIN_COOKIE } from '$lib/server/host-key';
import { requireAdmin } from '$lib/server/host-gate';

export const DELETE: RequestHandler = async ({ cookies }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	getApp().hostKey.revokeAll();
	cookies.delete(ADMIN_COOKIE, { path: '/' });
	return json({ ok: true, data: { signedIn: false } });
};
