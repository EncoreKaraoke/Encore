// D-23: POST /api/room/night/end -> ApiOk<{ undoUntil }>, End the night (H-09), and DELETE, its Undo inside the
// minute. The `night` room control (D-02). A second end while one is open is 409 stale; an Undo after the window is
// 410 undo_expired. See docs/SERVER.md#end-the-night.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { callerOf } from '$lib/server/checks/http';
import { endNight, undoEnd } from '$lib/server/nights/night-end';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';

export const POST: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	const gate = roomGate(app, joinedSingerId(cookies), 'night');
	if (!gate.ok) return roomGateRefusal(gate);
	const ended = endNight(app, callerOf(app, cookies)!);
	if (!ended.ok) return apiError(409, 'stale', { reason: 'ended' });
	return apiOk({ undoUntil: ended.undoUntil });
};

export const DELETE: RequestHandler = async ({ cookies }) => {
	const app = getApp();
	const gate = roomGate(app, joinedSingerId(cookies), 'night');
	if (!gate.ok) return roomGateRefusal(gate);
	if (!undoEnd(app)) return apiError(410, 'undo_expired');
	return apiOk({});
};
