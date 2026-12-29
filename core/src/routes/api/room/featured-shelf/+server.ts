// #6231 PUT /api/room/featured-shelf { shelf: SeeAllShelfId | null } -> ApiOk<{}> (AT-W-30's "Feature on every phone"
// on a built-in shelf): feature one of the built-in shelves by hand, so it leads every phone's home, or stop (null).
// One thing is featured at a time: featuring a shelf ends a crate featured by hand (the phase's crate takes the slot
// back), and featuring a crate ends the shelf (`featureByHand`). Every phone gets `room.patch { featuredShelf }`.
// The same gate as featuring a crate: canRoom('crates'). See docs/SERVER.md#crates.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asJoined } from '$lib/server/crates/http';
import { featureShelf } from '$lib/server/crates/featured';
import { isSeeAllShelf } from '$lib/contract/shelves';

export const PUT: RequestHandler = (event) =>
	asJoined(event, 'write', async (app) => {
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const { shelf } = body;
		if (shelf !== null && !isSeeAllShelf(shelf)) return apiFail(400, 'bad_request');
		featureShelf(app, shelf);
		return apiOk({});
	});
