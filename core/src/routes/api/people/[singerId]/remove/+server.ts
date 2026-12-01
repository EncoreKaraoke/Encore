// POST /api/people/:singerId/remove — remove someone from the room once the Undo window closes. Anyone joined may
// remove someone away; the host may remove anyone. DELETE cancels it within the window. See
// docs/SERVER.md#removing-people.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { peopleActor } from '$lib/server/singers/people-actor';
import { requestRemove, undoRemove } from '$lib/server/singers/remove';
import { REMOVE_UNDO_MS } from '$lib/contract';

const REFUSED = {
	unknown: { status: 404, error: 'not in this room' },
	self: { status: 409, error: 'use Leave to leave' },
	here: { status: 403, error: 'only the host can remove someone who is here' }
} as const;

export const POST: RequestHandler = async ({ cookies, params }) => {
	const app = getApp();
	const asker = peopleActor(app, cookies);
	if (!asker) return json({ error: 'join first' }, { status: 401 });
	const result = requestRemove(app, asker.roomId, asker.actor, params.singerId ?? '');
	if ('refused' in result) {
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
	if (result === 'forbidden') return json({ error: 'only who removed them, or the host' }, { status: 403 });
	if (result === 'gone') return json({ error: 'too late to undo' }, { status: 409 });
	return json({ undone: true });
};
