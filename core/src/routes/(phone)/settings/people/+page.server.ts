// The People page (proposal 50): anyone joined, and the host. The first list comes with the page; the page polls
// /api/people after that.
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { partyGate } from '$lib/server/settings-gate';
import { peopleActor } from '$lib/server/singers/people-actor';
import { listPeople } from '$lib/server/singers/remove';

export const load: PageServerLoad = (event) => {
	// Throws the join redirect for a visitor who is neither the host nor joined.
	partyGate(event);
	const app = getApp();
	const asker = peopleActor(app, event.cookies)!;
	return listPeople(app, asker.roomId, asker.actor);
};
