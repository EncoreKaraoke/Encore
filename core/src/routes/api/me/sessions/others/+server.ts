// D-34 (G-31) DELETE /api/me/sessions/others -> ApiOk<{ signedOut }>: sign out every other phone this person is kept
// on, and any copy of this one's cookie. Kept on this phone with a login only. See docs/SERVER.md#kept-people.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { takeWrite } from '$lib/server/http/with-caller';
import { BUCKET_REFILL_MS } from '$lib/server/people/accounts';
import { keptCaller, rotateDevice, signOutOtherPhones } from '$lib/server/people/keep';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

const retry = { 'Retry-After': String(BUCKET_REFILL_MS / 1000) };

export const DELETE: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const req = { request, url };
	const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	if (!me) return apiFail(401, 'not_joined');
	// A write on the shared bucket, as every other /api/me write (#5036).
	if (!takeWrite(me, app.now())) return apiFail(429, 'rate_limited', true, retry);
	const caller = keptCaller(app, cookies, req);
	if (!caller || !app.people.loginOf(caller.device.person.id)) return apiFail(403, 'forbidden');
	const signedOut = app.people.otherDeviceCount(caller.device.person.id, caller.device.deviceId);
	signOutOtherPhones(app, caller.device, caller.me.id);
	rotateDevice(app, cookies, caller.device, req);
	return apiOk({ signedOut });
};
