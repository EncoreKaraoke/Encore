// POST /api/account/login — { username, password } keeps THIS phone for that person: a new device row and cookie.
// The phone then joins with `returning: true`, as a kept phone does. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { readDevice, rotateDevice, setDeviceCookie } from '$lib/server/people/keep';
import { clientAddress, logIn } from '$lib/server/people/accounts';
import { readJsonBody } from '$lib/server/http/json-body';

export const POST: RequestHandler = async (event) => {
	const { cookies, request, url } = event;
	const app = getApp();
	const body = await readJsonBody(request);
	const result = await logIn(app, { username: body.username, password: body.password }, clientAddress(event));
	if (!result.ok) return json({ error: result.error }, { status: result.status });
	const { person } = result;
	const held = readDevice(app, cookies, { request, url });
	if (held?.person.id === person.id) {
		rotateDevice(app, cookies, held, { request, url });
	} else {
		// A phone kept for someone else stops being theirs: one person per phone.
		if (held) app.people.deleteDevice(held.deviceId);
		setDeviceCookie(cookies, app.people.addDevice(person.id, app.now()), { request, url });
	}
	return json({ person: { displayName: person.displayName, color: person.color } });
};
