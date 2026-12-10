// D-34 (G-31, S-07). POST /api/me/keep -> ApiOk<MeView>: keep tonight's singer on this phone, at any time.
// DELETE /api/me/keep -> ApiOk<MeView>: forget me. See docs/SERVER.md#kept-people.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { takeWrite } from '$lib/server/http/with-caller';
import { BUCKET_REFILL_MS } from '$lib/server/people/accounts';
import {
	clearDeviceCookie,
	forgetPerson,
	keepSinger,
	keepState,
	keptCaller,
	readDevice,
	setDeviceCookie
} from '$lib/server/people/keep';
import { meFor } from '$lib/server/singers/me';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { setSessionCookie } from '$lib/server/singers/session-cookie';

// Keep and Forget are writes on the shared bucket, as every other /api/me write (#5036).
const retry = { 'Retry-After': String(BUCKET_REFILL_MS / 1000) };
const limited = () => apiFail(429, 'rate_limited', true, retry);

/** The phone's own session, whatever room it was in: Keep still works on /ended after the room closed (D-39). */
export const POST: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const req = { request, url };
	const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	if (!me) return apiFail(403, 'forbidden');
	if (!takeWrite(me, app.now())) return limited();
	const device = readDevice(app, cookies, req);
	// Already kept on this phone: a no-op, not an error.
	if (keepState(me, device, app).kept) return apiOk(meFor(app, me, cookies, req));
	// Kept on another phone, or this phone is someone else's: Keep would make a second person. Log in instead.
	if (!keepState(me, device, app).canKeep) return apiFail(403, 'forbidden');
	const kept = keepSinger(app, me);
	setDeviceCookie(cookies, kept.deviceToken, req);
	setSessionCookie(cookies, kept.singerToken, request, url);
	const singer = app.singers.byId(me.id) ?? me;
	return apiOk({ ...meFor(app, singer, cookies, req), personId: kept.person.id, kept: true });
};

/** The person, its devices and sessions, its login, its nights and its playlists go; tonight's playlists go back to
 *  this singer, who stays in the room with their turns. The client confirms first: the server does not. */
export const DELETE: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const req = { request, url };
	const caller = keptCaller(app, cookies, req);
	if (!caller) return apiFail(403, 'forbidden');
	if (!takeWrite(caller.me, app.now())) return limited();
	forgetPerson(app, caller.device.person.id, caller.me.id);
	clearDeviceCookie(cookies, req);
	const singer = app.singers.byId(caller.me.id) ?? caller.me;
	return apiOk({ ...meFor(app, singer, cookies, req), kept: false, hasLogin: false });
};
