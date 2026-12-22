// D-35 POST /api/room/leave {} -> ApiOk<{}>: Leave (G-37). Your queued turns go, a duet you were partner to goes solo,
// hosting ends with you, your song on stage ends, and the session and its sockets close. Idempotent: a cookie whose
// session already ended is ok. After End the night closed your night it is 410 `room_ended`.
import type { RequestHandler } from '@sveltejs/kit';
import { isHttpError } from '@sveltejs/kit';
import { isEmptyRequest } from '$lib/contract/nights';
import { reportError } from '$lib/error-report';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { takeWrite } from '$lib/server/http/with-caller';
import { BAD, readBody } from '$lib/server/nights/http';
import { BUCKET_REFILL_MS } from '$lib/server/people/accounts';
import { leaveRoom, nightEndedFor } from '$lib/server/singers/leave';
import { SESSION_COOKIE } from '$lib/server/singers/session-token';
import { publicOriginIsHttps } from '$lib/server/public-origin';

export const POST: RequestHandler = async ({ cookies, request, url, locals }) => {
	try {
		const app = getApp();
		// The clear carries the set's own `secure` (#3891): a Secure clear from a plain-HTTP origin is dropped.
		const clear = { path: '/', secure: publicOriginIsHttps(request, url) };
		// No cookie at all is 401; one that names no session any more is an ended Leave, cleared below.
		if (!locals.caller.sessionCookie) return apiFail(401, 'not_joined');
		const body = await readBody(request);
		if (body === BAD || !isEmptyRequest(body)) return apiFail(400, 'bad_request');
		const me = locals.caller.session;
		// Clear with the SAME path the join set, or the delete does not apply and a reload rehydrates them.
		if (!me) {
			cookies.delete(SESSION_COOKIE, clear);
			return apiOk({});
		}
		if (!takeWrite(app, me))
			return apiFail(429, 'rate_limited', true, { 'Retry-After': String(BUCKET_REFILL_MS / 1000) });
		if (nightEndedFor(app, me)) return apiFail(410, 'room_ended');
		leaveRoom(app, me);
		cookies.delete(SESSION_COOKIE, clear);
		return apiOk({});
	} catch (err) {
		if (isHttpError(err)) throw err;
		reportError(err, { route: url.pathname, status: 500 }, (line) => console.error(`[core] leave: ${line}`));
		return apiFail(500, 'internal', true);
	}
};
