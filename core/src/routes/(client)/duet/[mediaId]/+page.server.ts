// G-28: a cold load of `/duet/[mediaId]` renders Discover with the sheet open over it (AR-32), so it takes Discover's
// load (the layout's gate first, then the streamed lists). A song nobody knows is S-03: the fixture room's songs when
// the page loads one, else the song API's 404. Any other failure still opens the sheet, which says what it can.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { load as discover } from '../../discover/+page.server';
import { fixtureSongs } from '$lib/server/fixture-songs';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	// S-09 while the box is starting: no song lookup, so its 404 can't take S-09's place.
	if ((await event.parent()).starting) return whileStarting();
	const data = await discover(event as unknown as Parameters<typeof discover>[0]);
	// Only the cold load asks: Discover's refetch of its lists runs this again on the client's data request.
	if (event.isDataRequest) return data;
	const id = event.params.mediaId;
	const fixture = fixtureSongs(event.locals);
	const known = fixture
		? fixture.has(id)
		: await event.fetch(`/api/songs/${encodeURIComponent(id)}`).then(
				(r) => r.status !== 404,
				() => true
			);
	if (!known) error(404, 'not_found');
	return data;
};
