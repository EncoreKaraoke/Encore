// POST /api/account/reset — { username, code, password } -> ApiOk<{ person: LoginPerson }> + `encore_device`: the
// admin's one-time code sets a new password, signs out every phone of the person, and keeps THIS one, as a login does.
// It answers as the login does (#3999): every wrong name or code is one 401 `bad_login`, so none tells whether the
// name exists (R1). See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import type { LoginPerson } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { setDeviceCookie } from '$lib/server/people/keep';
import { BUCKET_REFILL_MS, clientAddress, redeemResetCode } from '$lib/server/people/accounts';
import { readJsonBody } from '$lib/server/http/json-body';

export const POST: RequestHandler = async (event) => {
	const { cookies, request, url } = event;
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const input = { username: body.username, code: body.code, password: body.password };
	const result = await redeemResetCode(app, input, clientAddress(event));
	if (!result.ok && result.status === 429)
		return apiFail(429, 'rate_limited', true, { 'Retry-After': String(result.retryAfter ?? BUCKET_REFILL_MS / 1000) });
	// A password the rules refuse: the phone says which rule in its own words (AR-35).
	if (!result.ok && result.status === 400) return apiFail(400, 'bad_request');
	if (!result.ok) return apiFail(401, 'bad_login');
	const { person } = result;
	// The person's own phones were all signed out; a phone kept for someone else stops being theirs.
	const held = event.locals.caller.device;
	if (held && held.person.id !== person.id) app.people.deleteDevice(held.deviceId);
	setDeviceCookie(cookies, app.people.addDevice(person.id, app.now()), { request, url });
	return apiOk({ person: { name: person.displayName, slot: person.slot } satisfies LoginPerson });
};
