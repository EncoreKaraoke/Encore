// D-24: POST /api/room/people/{singerId}/remove -> ApiOk<{ undo }>. `canRoom('people')`: anyone joined removes anyone
// but themselves unless the host locked it; an admin session alone grants nothing (API-07). The removal is at once;
// `undo` restores it within 10 s (`../restore`). See docs/SERVER.md#removing-people.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { joinedSingerId } from '$lib/server/host-gate';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { peopleActor } from '$lib/server/singers/people-actor';
import { removePerson } from '$lib/server/singers/remove';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const app = getApp();
	const asker = peopleActor(app, cookies);
	if (!asker) return apiFail(401, 'not_joined');
	const result = removePerson(app, asker.roomId, asker.actor, params.singerId ?? '');
	if ('undo' in result) return apiOk({ undo: result.undo });
	if (result.refused === 'unknown') return apiFail(404, 'not_found');
	// Yourself is Leave's, not a removal.
	if (result.refused === 'self') return apiFail(409, 'forbidden');
	if (result.refused === 'not_yours') return apiFail(403, 'not_yours');
	const gate = roomGate(app, joinedSingerId(cookies), 'people');
	// The `people` gate's own 401/403, or the skip's lock when it was the song on stage that was locked.
	return gate.ok ? apiFail(403, 'locked') : roomGateRefusal(gate);
};
