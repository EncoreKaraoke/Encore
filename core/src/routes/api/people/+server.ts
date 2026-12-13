// GET /api/people — the room's members for the People page, here and away, each with whether the asker may remove
// them. A joined singer or the host. See docs/SERVER.md#removing-people.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { peopleActor } from '$lib/server/singers/people-actor';
import { listPeople } from '$lib/server/singers/remove';

export const GET: RequestHandler = async ({ locals }) => {
	const app = getApp();
	const asker = peopleActor(app, locals.caller);
	if (!asker) return json({ error: 'join first' }, { status: 401 });
	return json(listPeople(app, asker.roomId, asker.actor));
};
