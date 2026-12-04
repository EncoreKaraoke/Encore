// D-39 (S-07, H-09): GET /api/room/ended -> ApiOk<EndedView>, a cold load of /ended from the night record. Its
// `encore_singer` or `encore_device` cookie must be someone who was in that night; 404 not_found otherwise (S-03).
// See docs/SERVER.md#party-lifecycle.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { endedViewFor } from '$lib/server/nights/ended-view';
import { DEVICE_COOKIE, DEVICE_COOKIE_SECURE } from '$lib/server/people/repository';
import { SESSION_COOKIE } from '$lib/server/singers/repository';

export const GET: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	const singer = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	const device = app.people.byDevice(cookies.get(DEVICE_COOKIE_SECURE) ?? cookies.get(DEVICE_COOKIE), app.now());
	const view = endedViewFor(app, { singer, personId: device?.person.id ?? null });
	return view ? apiOk(view) : apiError(404, 'not_found');
};
