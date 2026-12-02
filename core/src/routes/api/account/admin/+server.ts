// PUT /api/account/admin { on } — this phone's own login unlocks Server from now on, or stops. Turning it on needs the
// admin key itself; turning it off needs the host. Only ever the caller's own account. See docs/SERVER.md#the-host-key.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { holdsHostKey, isHost } from '$lib/server/host-gate';
import { readJsonBody } from '$lib/server/http/json-body';
import { readDevice, rotateDevice, signOutOtherPhones } from '$lib/server/people/keep';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

export const PUT: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const body = await readJsonBody(request);
	if (typeof body.on !== 'boolean') return json({ error: 'on must be true or false' }, { status: 400 });
	if (!(body.on ? holdsHostKey(cookies) : isHost(cookies)))
		return json({ error: 'only the admin key can do this' }, { status: 403 });
	const req = { request, url };
	const device = readDevice(app, cookies, req);
	if (!device || !app.people.setAdmin(device.person.id, body.on, app.now()))
		return json({ error: 'log in on this phone first' }, { status: 409 });
	if (body.on) {
		// The flag follows the person, so every phone kept for them would be the host. Turning it on signs out the
		// others and re-keys this one, as Sign out the other phones does: only this phone, and logins after it, count.
		const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
		signOutOtherPhones(app, device, me?.id ?? '');
		rotateDevice(app, cookies, device, req);
	}
	return json({ admin: body.on });
};
