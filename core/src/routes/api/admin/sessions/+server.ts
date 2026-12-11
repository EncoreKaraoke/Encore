// D-03 DELETE /api/admin/sessions: sign out every admin-key session, this browser's included. A login with the admin
// flag is not a key session and stays. See docs/SERVER.md#the-host-key.
// From a login it ends that login's own sessions instead, every phone its person is kept on, and never a key session:
// a login may not lock the key's owner out.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { ADMIN_COOKIE } from '$lib/server/host-key';
import { adminVia, requireAdmin } from '$lib/server/host-gate';
import { signOutPhones } from '$lib/server/people/keep';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE } from '$lib/server/people/repository';
import { publicOriginIsHttps } from '$lib/server/public-origin';

export const DELETE: RequestHandler = async ({ cookies, request, url, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	if (adminVia(cookies) === 'login') {
		const device = app.people.byDevice(cookies.get(DEVICE_COOKIE_SECURE) ?? cookies.get(DEVICE_COOKIE), app.now());
		if (device) signOutPhones(app, device.person.id);
		return json({ ok: true, data: { signedIn: false } });
	}
	app.hostKey.revokeAll();
	// The set's own `secure` (#3891): a Secure clear from a plain-HTTP origin is dropped.
	cookies.delete(ADMIN_COOKIE, { path: '/', secure: publicOriginIsHttps(request, url) });
	return json({ ok: true, data: { signedIn: false } });
};
