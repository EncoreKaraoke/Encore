// POST /api/account/reset — { username, code, password }: the host's one-time code sets a new password, signs out
// every phone of the person, and keeps THIS one, as a login does. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { readDevice, setDeviceCookie } from '$lib/server/people/keep';
import { clientAddress, redeemResetCode } from '$lib/server/people/accounts';
import { readJsonBody } from '$lib/server/http/json-body';

export const POST: RequestHandler = async (event) => {
	const { cookies, request, url } = event;
	const app = getApp();
	const body = await readJsonBody(request);
	const input = { username: body.username, code: body.code, password: body.password };
	const result = await redeemResetCode(app, input, clientAddress(event));
	if (!result.ok) return json({ error: result.error }, { status: result.status });
	const { person } = result;
	// The person's own phones were all signed out; a phone kept for someone else stops being theirs.
	const held = readDevice(app, cookies, { request, url });
	if (held) app.people.deleteDevice(held.deviceId);
	setDeviceCookie(cookies, app.people.addDevice(person.id, app.now()), { request, url });
	return json({ person: { displayName: person.displayName, color: person.color } });
};
