// #2881 GET /api/room/history -> ApiOk<RoomHistory>: The room loves' head, for a caller joined to the room on now (the
// shelves' gate). See docs/SERVER.md#room-history.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { roomCallerOf } from '$lib/server/http/caller';
import { roomHistory } from '$lib/server/media/room-history';

export const GET: RequestHandler = async ({ locals }) => {
	const app = getApp();
	if (!roomCallerOf(locals.caller)) return apiFail(401, 'not_joined');
	return apiOk(roomHistory(app));
};
