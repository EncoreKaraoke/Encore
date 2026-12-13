// D-10 GET /api/room/shelves/{id}?cursor=&f=ready -> ApiOk<ShelfPage>: a shelf's whole list for See all (G-07),
// 50 a page, with the full list's total and readyCount. Only the four history shelves have one (shelves/reads.ts).
import type { RequestHandler } from '@sveltejs/kit';
import { readResponse } from '$lib/server/reads/result';
import { shelfPageRead } from '$lib/server/shelves/reads';

export const GET: RequestHandler = async (event) => {
	const q = event.url.searchParams;
	return readResponse(shelfPageRead(event, event.params.id ?? '', q.get('cursor'), q.get('f')));
};
