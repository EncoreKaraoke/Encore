// GET /api/settings — both scopes, as the clients render them. The global scope is written through
// PUT /api/admin/{network,rules,profile} (D-03, $lib/server/admin-settings); PUT /api/settings/room updates THIS ROOM
// (pacing, downward-only quality ceiling). A write broadcasts `settings:changed` with the combined payload, so a client
// never merges two events to know the effective state.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';

export const GET: RequestHandler = async () => {
	const app = getApp();
	return json(app.settings.getEffective(app.activeRoomId));
};
