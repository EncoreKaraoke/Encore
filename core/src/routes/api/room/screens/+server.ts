// D-41: GET /api/room/screens -> ApiOk<Screen[]>, the room's screens for a cold HTTP load (the snapshot and
// `room.patch { screens }` carry them on the socket). Anyone joined; each change is the `screens` room control, under
// ./[id]. See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';

export const GET: RequestHandler = ({ locals }) => {
	if (!locals.caller.singer) return apiFail(401, 'not_joined');
	return apiOk(getApp().screens?.screens() ?? []);
};
