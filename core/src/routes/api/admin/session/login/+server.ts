// D-30 PUT /api/admin/session/login { use }: this phone's own login opens Admin from now on, or stops. Turning it on
// needs the admin key's own session; turning it off needs an admin. Only ever the caller's own account.
// See docs/SERVER.md#the-host-key.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, holdsHostKey, requireAdmin } from '$lib/server/host-gate';
import { readJsonBody } from '$lib/server/http/json-body';
import { readDevice, rotateDevice, signOutOtherPhones } from '$lib/server/people/keep';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

export const PUT: RequestHandler = async ({ cookies, request, url, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiError(400, 'bad_request');
	if (typeof body.use !== 'boolean') return apiError(400, 'bad_request');
	// The key's own session, as link, rotate, `…/admin` and merge say it (#5036).
	if (body.use && !holdsHostKey(cookies)) return apiError(403, 'forbidden', { need: 'key' });
	const req = { request, url };
	const device = readDevice(app, cookies, req);
	if (!device || !app.people.setAdmin(device.person.id, body.use, app.now()))
		return apiError(409, 'stale', { login: 'none' });
	if (body.use) {
		// The flag follows the person, so every phone kept for them would be the host. Turning it on signs out the
		// others and re-keys this one, as Sign out the other phones does: only this phone, and logins after it, count.
		const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
		signOutOtherPhones(app, device, me?.id ?? '');
		rotateDevice(app, cookies, device, req);
	}
	return json({ ok: true, data: { use: body.use } });
};
