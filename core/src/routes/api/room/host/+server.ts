// D-02: POST /api/room/host (C-22 Take host) and DELETE /api/room/host (C-23 Stop being host). The host is the phone
// that took it (DL-OWN-05), and taking host locks nothing. See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';

const at = (ms: number) => new Date(ms).toISOString();

export const POST: RequestHandler = async ({ cookies }) => {
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	const app = getApp();
	const was = app.rooms.host(app.activeRoomId);
	// shortcut: the Undo of Stop being host (`restore`, D-40) lands with ENC-API-140; the body is not read until then.
	const { host, taken } = app.rooms.takeHost(app.activeRoomId, singerId, app.now());
	if (taken) return apiError(409, 'host_taken', { host: host.by.singerId });
	// Taking it again is a no-op: no delta and no notice, and `since` is kept.
	if (!was) app.roomChanged?.({ key: 'notice.host', by: host.by, at: at(app.now()) });
	return json({ ok: true, data: { host } });
};

export const DELETE: RequestHandler = async ({ cookies }) => {
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	const app = getApp();
	const host = app.rooms.host(app.activeRoomId);
	if (host?.by.singerId !== singerId) return apiError(403, 'forbidden');
	app.rooms.releaseHost(app.activeRoomId);
	app.roomChanged?.({ key: 'notice.release', by: host.by, at: at(app.now()) });
	return json({ ok: true, data: {} });
};
