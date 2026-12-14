// D-02 / A-19: POST /api/admin/rooms/{roomId}/release-host -> ApiOk<{}>: the admin ends a room's hosting, its locks
// and pending invites with it, and the room hears `notice.release`. Admin only (D-03); 404 when no such room; a room
// with no host is a no-op.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { voidInvites } from '$lib/server/rooms/handover';

export const POST: RequestHandler = async ({ cookies, params, locals }) => {
	const notAdmin = requireAdmin({ cookies, locals });
	if (notAdmin) return notAdmin;
	const app = getApp();
	const roomId = params.roomId ?? '';
	if (!app.rooms.byId(roomId)) return apiFail(404, 'not_found');
	const host = app.rooms.host(roomId);
	if (host) {
		// The served room's invitee and inviter hear the hand-over end (#4941).
		if (roomId === app.activeRoomId) voidInvites(app);
		app.rooms.releaseHost(roomId);
		// The served room's phones and TV hear it; another room's hosting just ends.
		if (roomId === app.activeRoomId)
			app.outbox.roomChanged({ key: 'notice.release', by: host.by, at: new Date(app.now()).toISOString() });
	}
	return apiOk({});
};
