// #6103: GET /api/lists/{id} -> ApiOk<ListDetail>: one outside list's tracks, each matched to a song the box can
// make (`song`), not found (`miss`, never addable) or still being looked up (`pending`; `matching` says ask again).
// Joined; 404 for no such list or a provider that is off; 503 provider_down when it didn't answer, with the
// provider's own Retry-After when it is holding off (429 here stays the singer's own search limit).
// See docs/SERVER.md#outside-lists.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, ok, takeSearch } from '$lib/server/songs/http';
import { listsOf } from '$lib/server/lists/service';

export const GET: RequestHandler = (event) =>
	asCaller(event, async (app, caller) => {
		const id = event.params.id ?? '';
		if (!id || id.length > 110) return fail(400, 'bad_request');
		if (!takeSearch(app, caller.singerId, 'online')) return fail(429, 'rate_limited', { 'Retry-After': '1' });
		const detail = await listsOf(app).detail(id, caller.singerId);
		if (detail === 'down') return fail(503, 'provider_down', { 'Retry-After': '30' });
		if (detail && 'retryAfterSec' in detail)
			return fail(503, 'provider_down', { 'Retry-After': String(Math.ceil(detail.retryAfterSec)) });
		return detail ? ok(detail) : fail(404, 'not_found');
	});
