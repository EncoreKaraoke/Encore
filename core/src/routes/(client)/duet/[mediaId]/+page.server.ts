// G-28: a cold load of `/duet/[mediaId]` renders Discover with the sheet open over it (AR-32), so it takes Discover's
// load (the layout's gate first, then the streamed lists). A song nobody knows is S-03: the fixture room's songs when
// the page loads one, else the song read's 404 (the API's own, #5577). Any other failure still opens the sheet, which says what it can.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { load as discover } from '../../+page.server';
import { fixtureSongs } from '$lib/server/fixture-songs';
import { songRead } from '$lib/server/songs/reads';
import { tryRead } from '$lib/server/reads/result';
import { whileStarting } from '$lib/client/moment/starting';

export const load: PageServerLoad = async (event) => {
	// S-09 while the box is starting: no song lookup, so its 404 can't take S-09's place.
	if ((await event.parent()).starting) return whileStarting();
	const data = await discover(event as unknown as Parameters<typeof discover>[0]);
	// Only the cold load asks: Discover's refetch of its lists runs this again on the client's data request.
	if (event.isDataRequest) return data;
	const id = event.params.mediaId;
	const fixture = fixtureSongs(event.locals);
	if (fixture ? !fixture.has(id) : missing(event, id)) error(404, 'not_found');
	return data;
};

/** The song read's 404 (#5577); any other answer, or a fault (logged), leaves it to the sheet. */
function missing(event: Parameters<PageServerLoad>[0], id: string): boolean {
	const r = tryRead(event, () => songRead(event, id));
	return !!r && !r.ok && r.status === 404;
}
