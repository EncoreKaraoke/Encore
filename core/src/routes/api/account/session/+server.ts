// DELETE /api/account/session — log out: forget THIS phone (its device row and cookie). The account and its other
// phones stay; leaving tonight's room is /api/leave. See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { clearDeviceCookie, readDevice } from '$lib/server/people/keep';

export const DELETE: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const device = readDevice(app, cookies, { request, url });
	if (device) app.people.deleteDevice(device.deviceId);
	clearDeviceCookie(cookies, { request, url });
	return json({ ok: true });
};
