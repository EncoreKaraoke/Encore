// #2881 GET /api/room/history -> ApiOk<RoomHistory>: The room loves' head, for a caller joined to the room on now (the
// shelves' gate). See docs/SERVER.md#room-history.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { historyOwner } from '$lib/server/nights/service';
import { roomHistory } from '$lib/server/media/room-history';

export const GET: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const caller = historyOwner(app, cookies, { request, url });
	if (!caller || caller.me.roomId !== app.activeRoomId) return apiFail(401, 'not_joined');
	return apiOk(roomHistory(app));
};
