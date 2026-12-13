// D-10 GET /api/room/shelves?phase= -> ApiOk<Shelf[]>: Discover's shelves for the joined caller, in render order.
// `phase` picks the lead crate when no crate is featured; absent is the room's own phase (shelves/reads.ts).
import type { RequestHandler } from '@sveltejs/kit';
import { readResponse } from '$lib/server/reads/result';
import { shelvesRead } from '$lib/server/shelves/reads';

export const GET: RequestHandler = async (event) =>
	readResponse(shelvesRead(event, event.url.searchParams.get('phase')));
