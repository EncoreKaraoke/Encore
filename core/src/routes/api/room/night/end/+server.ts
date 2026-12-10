// D-39 (H-09) on D-23: POST /api/room/night/end { when?: 'now' | 'after-next' } -> ApiOk<EndNightResult>, End now
// or One more song then end, under the `night` room control (D-02). DELETE {} -> ApiOk<{}> is End now's Undo inside
// the minute, or cancels a pending One more song: its maker's, or anyone's with `night`. See
// docs/SERVER.md#party-lifecycle.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readOptionalJson } from '$lib/server/http/json-body';
import { callerOf } from '$lib/server/checks/http';
import { endNight, settleNightEnd, undoEnd, undoerOf } from '$lib/server/nights/night-end';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';

export const POST: RequestHandler = async ({ cookies, request }) => {
	const app = getApp();
	// The session before any work (#5036): no cookie is 401 whatever the body.
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	const body = await readOptionalJson(request);
	const when = body?.when ?? 'now';
	if (!body || Object.keys(body).some((k) => k !== 'when') || (when !== 'now' && when !== 'after-next'))
		return apiError(400, 'bad_request');
	const gate = roomGate(app, singerId, 'night');
	if (!gate.ok) return roomGateRefusal(gate);
	const { ok: _ok, ...ended } = endNight(app, callerOf(app, cookies)!, when);
	if ('code' in ended) return apiError(ended.code === 'stale' ? 409 : 410, ended.code);
	return apiOk(ended);
};

export const DELETE: RequestHandler = async ({ cookies, request }) => {
	const app = getApp();
	const singerId = joinedSingerId(cookies);
	if (!singerId) return apiError(401, 'not_joined');
	const body = await readOptionalJson(request);
	if (!body || Object.keys(body).length) return apiError(400, 'bad_request');
	// A window that ran out closes first, so nothing left to undo reads as that, whoever asks.
	settleNightEnd(app);
	const maker = undoerOf(app);
	if (maker === null) return apiError(410, 'undo_expired');
	if (maker !== singerId && !roomGate(app, singerId, 'night').ok) return apiError(403, 'forbidden');
	if (!undoEnd(app)) return apiError(410, 'undo_expired');
	return apiOk({});
};
