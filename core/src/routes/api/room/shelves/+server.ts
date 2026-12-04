// D-10 GET /api/room/shelves?phase= -> ApiOk<Shelf[]>: Discover's shelves for the joined caller, in render order.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { historyOwner } from '$lib/server/nights/service';
import { shelfSource } from '$lib/server/shelves/service';
import { shelvesFor } from '$lib/server/shelves/shelves';

const PHASES = ['warmup', 'peak', 'late'];

export const GET: RequestHandler = async ({ cookies, request, url }) => {
	const app = getApp();
	const caller = historyOwner(app, cookies, { request, url });
	if (!caller) return apiFail(401, 'not_joined');
	// shortcut: the phase picks the lead crate, which is D-09's; it is checked now so callers send it from the start.
	const phase = url.searchParams.get('phase');
	if (phase !== null && !PHASES.includes(phase)) return apiFail(400, 'bad_request');
	return apiOk(shelvesFor(shelfSource(app, caller.owner.personId)));
};
