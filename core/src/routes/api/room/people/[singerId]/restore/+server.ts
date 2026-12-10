// D-24: POST /api/room/people/{singerId}/restore { undo } -> ApiOk<{}>: a removal undone within 10 s puts the person
// and their turns back in place. The remover, or anyone `canRoom('people')` lets in. See docs/SERVER.md#removing-people.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { joinedSingerId } from '$lib/server/host-gate';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { peopleActor } from '$lib/server/singers/people-actor';
import { restorePerson } from '$lib/server/singers/remove';

export const POST: RequestHandler = async ({ cookies, params, request }) => {
	const app = getApp();
	const asker = peopleActor(app, cookies);
	// An admin session alone is not joined (API-07): 401 up front, whatever the id (#5036).
	if (!asker?.actor.singerId) return apiFail(401, 'not_joined');
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const { undo } = body;
	if (typeof undo !== 'string') return apiFail(400, 'bad_request');
	const result = restorePerson(app, asker.actor, undo, params.singerId ?? '');
	if (result === 'restored') return apiOk({});
	if (result === 'expired') return apiFail(410, 'undo_expired');
	if (result === 'not_found') return apiFail(404, 'not_found');
	if (result === 'duplicate') return apiFail(409, 'duplicate');
	const gate = roomGate(app, joinedSingerId(cookies), 'people');
	return gate.ok ? apiFail(403, 'locked') : roomGateRefusal(gate);
};
