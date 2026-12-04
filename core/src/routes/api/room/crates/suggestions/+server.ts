// D-09 GET /api/room/crates/suggestions -> ApiOk<{ name: string }[]>: starter names for C-12's empty state, none a
// crate the room already has. A chip makes an empty crate through `POST /api/room/crates`. Joined.
import type { RequestHandler } from '@sveltejs/kit';
import { apiOk } from '$lib/server/http/api';
import { asJoined } from '$lib/server/crates/http';
import { starterNames } from '$lib/server/crates/featured';

export const GET: RequestHandler = (event) => asJoined(event, 'read', (app) => apiOk(starterNames(app)));
