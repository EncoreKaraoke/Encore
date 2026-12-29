// #6103: GET /api/lists/shelves?limit= -> ApiOk<ListShelf[]>: Discover's outside shelves, one per kind, country and
// tag the room picked (`RoomSettings.listShelves`) that a provider that is on answers. Joined; under search's online
// cap, since a miss in the cache asks the providers. See docs/SERVER.md#outside-lists.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, ok, takeSearch } from '$lib/server/songs/http';
import { listsOf } from '$lib/server/lists/service';

const LIMIT_MAX = 20;

export const GET: RequestHandler = (event) =>
	asCaller(event, async (app, caller) => {
		const raw = event.url.searchParams.get('limit');
		const limit = raw === null ? 10 : Number(raw);
		if (!Number.isInteger(limit) || limit < 1 || limit > LIMIT_MAX) return fail(400, 'bad_request');
		if (!takeSearch(app, caller.singerId, 'online')) return fail(429, 'rate_limited', { 'Retry-After': '1' });
		return ok(await listsOf(app).shelves(app.settings.getRoom(app.activeRoomId).listShelves, limit));
	});
