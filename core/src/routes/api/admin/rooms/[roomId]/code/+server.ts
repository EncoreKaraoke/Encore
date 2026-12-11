// D-19 / D-46 POST /api/admin/rooms/{roomId}/code -> ApiOk<{ code, previousCode, previousCodeUntil }>: a new join code
// (A-14 "Make a new one", R21). Phones already in stay in; no Undo. Admin only (D-03); 404 when no such room.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { rotateRoomCode } from '$lib/server/rooms/code';

export const POST: RequestHandler = async ({ cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const app = getApp();
	const room = rotateRoomCode(app, params.roomId ?? '');
	if (!room) return apiFail(404, 'not_found');
	const { previousCode, previousCodeUntil } = app.rooms.codeState(room.id);
	return apiOk({ code: room.code, previousCode, previousCodeUntil: new Date(previousCodeUntil!).toISOString() });
};
