// D-10 GET /api/room/shelves?phase= -> ApiOk<Shelf[]>: Discover's shelves for the joined caller, in render order.
// `phase` picks the lead crate when no crate is featured; absent is the room's own phase.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { isPhase } from '$lib/server/crates/service';
import { shelfSourceFor } from '$lib/server/shelves/service';
import { shelvesFor } from '$lib/server/shelves/shelves';

export const GET: RequestHandler = async ({ cookies, request, url }) => {
	const phase = url.searchParams.get('phase');
	const src = shelfSourceFor(getApp(), cookies, { request, url }, isPhase(phase) ? phase : null);
	if (!src) return apiFail(401, 'not_joined');
	if (phase !== null && !isPhase(phase)) return apiFail(400, 'bad_request');
	return apiOk(shelvesFor(src));
};
