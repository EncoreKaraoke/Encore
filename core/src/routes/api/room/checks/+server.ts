// D-13: GET /api/room/checks -> the room's setup checks, also pushed live as `room.patch {checks}`. Anyone joined; the
// technical `details` are the admin's. See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { forGuest } from '$lib/server/checks/build';
import { callerOf, isAdmin } from '$lib/server/checks/http';

export const GET: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	if (!callerOf(app, cookies) && !isAdmin(cookies)) return apiFail(401, 'not_joined');
	// Built now, as the old route was: a read is the moment someone looks, and a change found here reaches the room too.
	const list = await app.checks.refresh(app);
	return apiOk(isAdmin(cookies) ? list : forGuest(list));
};
