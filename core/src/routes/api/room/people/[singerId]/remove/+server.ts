// D-24: POST /api/room/people/{singerId}/remove -> ApiOk<{ undo }>. `canRoom('people')`: anyone joined removes anyone
// but themselves unless the host locked it; an admin session alone grants nothing (API-07). The removal is at once;
// `undo` restores it within 10 s (`../restore`). See docs/SERVER.md#removing-people.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { peopleActor } from '$lib/server/singers/people-actor';
import { removePerson } from '$lib/server/singers/remove';

export const POST: RequestHandler = async ({ locals, params }) => {
	const app = getApp();
	const asker = peopleActor(app, locals.caller);
	// An admin session alone is not joined (API-07): 401 up front, whatever the id (#5036).
	if (!asker?.actor.singerId) return apiFail(401, 'not_joined');
	const result = removePerson(app, asker.roomId, asker.actor, params.singerId ?? '');
	if ('undo' in result) return apiOk({ undo: result.undo });
	if (result.refused === 'unknown') return apiFail(404, 'not_found');
	// Yourself is Leave's, not a removal: a request that can never succeed, `400 bad_request` as handover's own (#5036).
	if (result.refused === 'self') return apiFail(400, 'bad_request');
	if (result.refused === 'not_yours') return apiFail(403, 'not_yours');
	const gate = roomGate(app, asker.actor.singerId, 'people');
	if (!gate.ok) return roomGateRefusal(gate);
	// The skip of the song on stage was the lock: it names its host too, when one holds it (#5036).
	const skip = roomGate(app, asker.actor.singerId, 'skip');
	return skip.ok ? apiFail(403, 'locked') : roomGateRefusal(skip);
};
