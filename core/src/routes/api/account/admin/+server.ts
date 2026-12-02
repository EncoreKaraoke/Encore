// PUT /api/account/admin { on } — this phone's own login unlocks Server from now on, or stops. Turning it on needs the
// admin key itself; turning it off needs the host. Only ever the caller's own account. See docs/SERVER.md#the-host-key.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { holdsHostKey, isHost } from '$lib/server/host-gate';
import { readJsonBody } from '$lib/server/http/json-body';
import { readDevice } from '$lib/server/people/keep';

export const PUT: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const body = await readJsonBody(request);
	if (typeof body.on !== 'boolean') return json({ error: 'on must be true or false' }, { status: 400 });
	if (!(body.on ? holdsHostKey(cookies) : isHost(cookies)))
		return json({ error: 'only the admin key can do this' }, { status: 403 });
	const device = readDevice(app, cookies, { request, url });
	if (!device || !app.people.setAdmin(device.person.id, body.on, app.now()))
		return json({ error: 'log in on this phone first' }, { status: 409 });
	return json({ admin: body.on });
};
