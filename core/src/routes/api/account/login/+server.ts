// D-34 (G-04, G-32) POST /api/account/login `LoginRequest` -> ApiOk<{ person: LoginPerson }> + `encore_device`: keeps
// THIS phone for that person, a new device row and cookie. The phone then joins with `returning: true`, as a kept phone
// does. Open and rate-limited. Every failure is one identical answer, so none tells whether the name exists (R1).
// See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import type { LoginPerson, LoginRequest } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readDevice, rotateDevice, setDeviceCookie } from '$lib/server/people/keep';
import { BUCKET_REFILL_MS, clientAddress, logIn } from '$lib/server/people/accounts';
import { readJsonBody } from '$lib/server/http/json-body';

export const POST: RequestHandler = async (event) => {
	const { cookies, request, url } = event;
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	// Unvalidated here: `logIn` checks both, and the client sends no length rule (ruling R2).
	const input: Record<keyof LoginRequest, unknown> = { username: body.username, password: body.password };
	const result = await logIn(app, input, clientAddress(event));
	// A lockout and the spent bucket read alike: 429 with no detail (R20). A lock's Retry-After is the time left on it.
	if (!result.ok && result.status === 429)
		return apiFail(429, 'rate_limited', true, { 'Retry-After': String(result.retryAfter ?? BUCKET_REFILL_MS / 1000) });
	if (!result.ok) return apiFail(401, 'bad_login');
	const { person } = result;
	const held = readDevice(app, cookies, { request, url });
	if (held?.person.id === person.id) {
		rotateDevice(app, cookies, held, { request, url });
	} else {
		// A phone kept for someone else stops being theirs: one person per phone.
		if (held) app.people.deleteDevice(held.deviceId);
		setDeviceCookie(cookies, app.people.addDevice(person.id, app.now()), { request, url });
	}
	return apiOk({ person: { name: person.displayName, slot: person.slot } satisfies LoginPerson });
};
