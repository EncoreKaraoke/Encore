// D-33: POST /api/join (G-01 "I'm in", G-03 "Start singing", G-04 after login, S-11 Try again). `JoinRequest` ->
// `ApiOk<JoinResult>`, and sets `encore_singer`. `returning: true` is proved by this phone's cookies only (R1).
// Idempotent by `opId` for 10 min (D-20). Rate-limited per address, before the body is read (DL-BLD-35).
// See docs/SERVER.md#joining.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { parseJoinRequest } from '$lib/contract/join';
import { join, joinRateLimit } from '$lib/server/singers/join-request';
import { setSessionCookie } from '$lib/server/singers/session-cookie';
import { requireJsonType } from '$lib/server/http/json-body';
import { fromAnotherMachine } from '$lib/server/loopback';
import type { ApiError } from '$lib/contract';

export const POST: RequestHandler = async ({ request, cookies, url, locals, getClientAddress }) => {
	requireJsonType(request);
	const app = getApp();
	const limited = joinRateLimit(app, getClientAddress(), request);
	if (limited)
		return json({ ok: false, code: 'rate_limited', retryable: true } satisfies ApiError, {
			status: 429,
			headers: { 'retry-after': String(limited.retryAfter) }
		});
	const body = parseJoinRequest(await request.json().catch(() => null));
	if (!body) return json({ ok: false, code: 'bad_request', retryable: false } satisfies ApiError, { status: 400 });
	const r = join(app, body, cookies, { request, url, locals }, getClientAddress());
	if (!r.ok) {
		const retryable = r.code === 'room_full';
		const error: ApiError = { ok: false, code: r.code, retryable, ...(r.detail && { detail: r.detail }) };
		return json(error, { status: r.status });
	}
	// ONE cookie: the session token resolves through the singers row to exactly one room, so no room is ever read from
	// a client-supplied value (see $lib/server/realtime/room-scope).
	setSessionCookie(cookies, r.token, request, url);
	// #5273: a phone from another machine got here, so the address works even with none declared.
	if (fromAnotherMachine(getClientAddress(), url.origin)) void app.checks.phoneJoined(app).catch(() => {});
	return json({ ok: true, data: r.result });
};
