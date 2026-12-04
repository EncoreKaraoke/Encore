// GET /api/settings — both scopes, as the clients render them. The global scope is written through
// PUT /api/admin/{network,rules,profile} (D-46, $lib/server/admin/box-settings); PUT /api/room/settings updates THIS ROOM
// (D-31). A write broadcasts `settings:changed` with the combined payload, so a client never merges two events to know
// the effective state.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';

export const GET: RequestHandler = async () => {
	const app = getApp();
	return json(app.settings.getEffective(app.activeRoomId));
};
