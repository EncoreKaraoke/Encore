// D-34 (G-32) PUT /api/me/password { username?, password?, currentPassword? } -> ApiOk<MeView>: make this kept
// person's login, or change its username, its password or both. A password is taken on this one same-origin JSON PUT
// only: never on the socket, in a URL or in a log. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp, roomSyncOf } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { takeWrite } from '$lib/server/http/with-caller';
import { BUCKET_REFILL_MS, changeLogin, clientAddress } from '$lib/server/people/accounts';
import { keptCaller, rotateDevice, signOutOtherPhones } from '$lib/server/people/keep';
import { meFor } from '$lib/server/singers/me';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

// 03's write cap on the one shared bucket (#3839), on top of the log-in's own address bucket.
const retry = { 'Retry-After': String(BUCKET_REFILL_MS / 1000) };

export const PUT: RequestHandler = async (event) => {
	const { cookies, request, url } = event;
	const app = getApp();
	const req = { request, url };
	const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	if (!me) return apiFail(401, 'not_joined');
	if (!takeWrite(me, app.now())) return apiFail(429, 'rate_limited', true, retry);
	const caller = keptCaller(app, cookies, req);
	if (!caller) return apiFail(403, 'forbidden');
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const input = { username: body.username, password: body.password, currentPassword: body.currentPassword };
	const changed = await changeLogin(app, caller.device.person.id, input, clientAddress(event));
	if (!changed.ok) {
		if (changed.code === 'rate_limited') return apiFail(429, 'rate_limited', true, retry);
		if (changed.code === 'bad_login') return apiFail(401, 'bad_login');
		if (changed.code === 'duplicate') return apiFail(409, 'duplicate', false, undefined, { field: 'username' });
		return apiFail(400, 'bad_request');
	}
	// A new password signs out every other phone and any copy of this one's cookie.
	if (changed.passwordChanged) {
		signOutOtherPhones(app, caller.device, caller.me.id);
		rotateDevice(app, cookies, caller.device, req);
	}
	// Your own phones' `me.patch { hasLogin, username }` ride the room's next diff.
	app.publish(roomSyncOf(app));
	return apiOk(meFor(app, app.singers.byId(me.id) ?? me, cookies, req));
};
