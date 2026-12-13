// D-13: GET /api/room/checks -> the room's setup checks, also pushed live as `room.patch {checks}`. Anyone joined; the
// technical `details` are the admin's. See docs/SERVER.md#setup-checks.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { forGuest } from '$lib/server/checks/build';

export const GET: RequestHandler = async ({ locals: { caller } }) => {
	const app = getApp();
	if (!caller.singer && !caller.isAdmin) return apiFail(401, 'not_joined');
	// Built now, as the old route was: a read is the moment someone looks, and a change found here reaches the room too.
	const list = await app.checks.refresh(app);
	return apiOk(caller.isAdmin ? list : forGuest(list));
};
