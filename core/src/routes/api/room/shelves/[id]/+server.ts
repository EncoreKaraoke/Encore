// D-10 GET /api/room/shelves/{id}?cursor=&f=ready -> ApiOk<ShelfPage>: a shelf's whole list for See all (G-07),
// 50 a page, with the full list's total and readyCount. Only the four history shelves have one.
import type { RequestHandler } from '@sveltejs/kit';
import { SEE_ALL_SHELVES, type SeeAllShelfId } from '$lib/contract';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { historyOwner } from '$lib/server/nights/service';
import { shelfSource } from '$lib/server/shelves/service';
import { pageFor } from '$lib/server/shelves/shelves';

export const GET: RequestHandler = async ({ cookies, request, url, params }) => {
	const app = getApp();
	const caller = historyOwner(app, cookies, { request, url });
	if (!caller) return apiFail(401, 'not_joined');
	const id = params.id as SeeAllShelfId;
	if (!SEE_ALL_SHELVES.includes(id)) return apiFail(404, 'not_found');
	const q = url.searchParams;
	const page = pageFor(shelfSource(app, caller.owner.personId), id, q.get('cursor'), q.get('f'));
	return page === 'bad_request' ? apiFail(400, 'bad_request') : apiOk(page);
};
