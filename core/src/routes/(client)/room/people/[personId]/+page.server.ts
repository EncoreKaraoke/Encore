// C-11 Person: an unknown id, or someone no longer in the room tonight, is S-03 on arrival (§1 Guards). The fixture
// room's people when the page loads one, else the room's here and away, as D-20's people are.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { fixturePeople } from '$lib/server/fixture-people';
import { roomMembership } from '$lib/server/singers/join';
import { peopleActor } from '$lib/server/singers/people-actor';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async ({ cookies, locals, params, parent }) => {
	// The layout's gate first (DL-BLD-58's 404 unless previewed, then AR-31); S-09 while the box is starting.
	if ((await parent()).starting) return whileStarting();
	const id = params.personId;
	const fixture = fixturePeople(locals);
	if (fixture) {
		if (!fixture.has(id)) error(404, 'not_found');
		return {};
	}
	const app = getApp();
	const asker = peopleActor(app, cookies);
	if (!asker) return {};
	const { here, away } = roomMembership(app, asker.roomId);
	if (!here.some((s) => s.id === id) && !away.some((s) => s.id === id)) error(404, 'not_found');
	return {};
};
