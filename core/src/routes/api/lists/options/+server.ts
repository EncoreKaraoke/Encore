// #6103: GET /api/lists/options -> ApiOk<ListOptions>: the kinds, and whether countries and tags, the providers an
// admin turned on can answer, so the party setting (`RoomSettings.listShelves`) offers only these. Joined; asks no
// provider. See docs/SERVER.md#outside-lists.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, ok } from '$lib/server/songs/http';
import { listsOf } from '$lib/server/lists/service';

export const GET: RequestHandler = (event) => asCaller(event, async (app) => ok(await listsOf(app).options()));
