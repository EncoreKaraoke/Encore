// GET /api/account — this kept phone's username, or null. POST — add a login to the kept person, or change it.
// See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { keptCaller, rotateDevice, signOutOtherPhones } from '$lib/server/people/keep';
import { clientAddress, saveLogin } from '$lib/server/people/accounts';
import { readJsonBody } from '$lib/server/http/json-body';

const NOT_KEPT = { error: 'Keep yourself on this phone first.' };

export const GET: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const caller = keptCaller(app, cookies, { request, url });
	if (!caller) return json(NOT_KEPT, { status: 401 });
	return json({ username: app.people.loginOf(caller.device.person.id)?.username ?? null });
};

export const POST: RequestHandler = async (event) => {
	const { cookies, request, url } = event;
	const app = getApp();
	const body = await readJsonBody(request);
	const caller = keptCaller(app, cookies, { request, url });
	if (!caller) return json(NOT_KEPT, { status: 401 });
	const input = { username: body.username, password: body.password, currentPassword: body.currentPassword };
	const saved = await saveLogin(app, caller.device.person.id, input, clientAddress(event));
	if (!saved.ok) return json({ error: saved.error }, { status: saved.status });
	// A new password signs out every other phone and any copy of this one's cookie.
	if (saved.changed) {
		signOutOtherPhones(app, caller.device, caller.me.id);
		rotateDevice(app, cookies, caller.device, { request, url });
	}
	return json({ username: saved.username });
};
