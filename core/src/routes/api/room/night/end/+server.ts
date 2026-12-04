// D-23, D-39: POST /api/room/night/end { when? } -> ApiOk<EndNightResult>, End now or One more song then end (H-09);
// DELETE, its Undo inside the minute, or the cancel of a pending One more song. POST is the `night` room control
// (D-02); DELETE is also theirs who asked for it. See docs/SERVER.md#end-the-night.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, joinedSingerId } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readOptionalBody } from '$lib/server/http/json-body';
import { callerOf } from '$lib/server/checks/http';
import { endNight, undoEnd, type Refusal } from '$lib/server/nights/night-end';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { isEmptyRequest, isEndNightRequest } from '$lib/contract/night';

const refusal = (r: Refusal) => apiError(r.status, r.code, r.detail);

export const POST: RequestHandler = async ({ cookies, request }) => {
	const app = getApp();
	const body = await readOptionalBody(request);
	if (!isEndNightRequest(body)) return apiError(400, 'bad_request');
	const gate = roomGate(app, joinedSingerId(cookies), 'night');
	if (!gate.ok) return roomGateRefusal(gate);
	const ended = endNight(app, callerOf(app, cookies)!, body.when ?? 'now');
	return ended.ok ? apiOk(ended.result) : refusal(ended);
};

export const DELETE: RequestHandler = async ({ cookies, request }) => {
	const app = getApp();
	if (!isEmptyRequest(await readOptionalBody(request))) return apiError(400, 'bad_request');
	const caller = callerOf(app, cookies);
	if (!caller) return apiError(401, 'not_joined');
	const undone = undoEnd(app, caller, roomGate(app, caller.singerId, 'night').ok);
	return undone.ok ? apiOk({}) : refusal(undone);
};
