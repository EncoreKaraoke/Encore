// POST /api/people/:singerId/remove — remove someone from the room once the Undo window closes. The `people` room
// control (D-02): anyone joined may remove anyone but themselves, unless the room's host locked it; an admin session
// alone grants nothing (API-07). DELETE cancels it within the window. See docs/SERVER.md#removing-people.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { joinedSingerId } from '$lib/server/host-gate';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { peopleActor } from '$lib/server/singers/people-actor';
import { requestRemove, undoRemove } from '$lib/server/singers/remove';
import { REMOVE_UNDO_MS } from '$lib/contract';

const REFUSED = {
	unknown: { status: 404, error: 'not in this room' },
	self: { status: 409, error: 'use Leave to leave' },
	locked: { status: 403, error: 'The host locked this.' }
} as const;

/** The `people` gate's own 401 `not_joined` / 403 `locked`, or the plain 403 if it opened since. */
function peopleRefusal(app: ReturnType<typeof getApp>, cookies: Parameters<typeof joinedSingerId>[0]): Response {
	const gate = roomGate(app, joinedSingerId(cookies), 'people');
	return gate.ok ? json({ error: REFUSED.locked.error, reason: 'locked' }, { status: 403 }) : roomGateRefusal(gate);
}

export const POST: RequestHandler = async ({ cookies, params }) => {
	const app = getApp();
	const asker = peopleActor(app, cookies);
	if (!asker) return json({ error: 'join first' }, { status: 401 });
	const result = requestRemove(app, asker.roomId, asker.actor, params.singerId ?? '');
	if ('refused' in result) {
		if (result.refused === 'locked') return peopleRefusal(app, cookies);
		const { status, error } = REFUSED[result.refused];
		return json({ error, reason: result.refused }, { status });
	}
	return json({ pending: true, undoMs: REMOVE_UNDO_MS });
};

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	const app = getApp();
	const asker = peopleActor(app, cookies);
	if (!asker) return json({ error: 'join first' }, { status: 401 });
	const result = undoRemove(app, asker.actor, params.singerId ?? '');
	if (result === 'forbidden') return peopleRefusal(app, cookies);
	if (result === 'gone') return json({ error: 'too late to undo' }, { status: 409 });
	return json({ undone: true });
};
