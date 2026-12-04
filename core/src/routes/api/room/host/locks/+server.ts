// D-02: PUT /api/room/host/locks { locks } (C-23 switches): the host locks exactly these room controls. The host only.
// See docs/SERVER.md#the-room-host.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { readJsonBody } from '$lib/server/http/json-body';
import { ROOM_CONTROLS, type RoomControl } from '$lib/contract/roles';

const isControl = (c: unknown): c is RoomControl => ROOM_CONTROLS.includes(c as RoomControl);

export const PUT: RequestHandler = async ({ cookies, request }) => {
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	const app = getApp();
	const was = app.rooms.host(app.activeRoomId);
	if (was?.by.singerId !== singerId) return apiError(403, 'forbidden');
	const body = await readJsonBody(request);
	if (!Array.isArray(body.locks) || !body.locks.every(isControl)) return apiError(400, 'bad_request');
	// shortcut: Lock everything (`all`, rooms.host_lock_all) is D-40 (ENC-API-140); until then only `all: false` is taken.
	if (body.all !== undefined && body.all !== false) return apiError(400, 'bad_request', { all: 'D-40' });
	const locks = ROOM_CONTROLS.filter((c) => (body.locks as RoomControl[]).includes(c));
	app.rooms.setHostLocks(app.activeRoomId, locks);
	const host = app.rooms.host(app.activeRoomId)!;
	// One `notice.lock` per newly locked control, `what` naming it; opening a control tells nobody, only the deltas.
	const added = locks.filter((c) => !was.locks.includes(c));
	const removed = was.locks.filter((c) => !locks.includes(c));
	const at = new Date(app.now()).toISOString();
	if (added.length || removed.length)
		app.roomChanged?.(...added.map((what) => ({ key: 'notice.lock' as const, by: host.by, what, at })));
	return json({ ok: true, data: { host } });
};
