// D-08 POST /api/me/playlists/{id}/add-all { confirm: true } -> ApiOk<AddAllReport> + the line's deltas: what fits now
// goes into the caller's picks. The owner's only: anyone else's playlist is 404 not_found (DL-OWN-07). Not idempotent:
// the client refuses it offline (D-08).
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { addAll } from '$lib/server/playlists/add-all';
import { asCaller } from '$lib/server/playlists/http';
import { keepSeatOrEnd } from '$lib/server/singers/join';

export const POST: RequestHandler = (event) =>
	asCaller(event, 'write', async (app, owner) => {
		const row = app.playlists.get(owner, event.params.id ?? '');
		if (!row) return apiFail(404, 'not_found');
		if ((await readJsonBody(event.request))?.confirm !== true) return apiFail(400, 'bad_request');
		// #5377: a turn in the line keeps a seat in the room, so a gone seat in a full room is refused before it books
		// one: its session ends, as at its socket's join, and it joins again.
		const me = app.singers.byId(owner.singerId);
		if (me && !keepSeatOrEnd(app, me)) return apiFail(401, 'not_joined');
		const report = addAll(app, row, owner.singerId);
		// The songs are in the line; a failed mark only leaves the list order as it was.
		if (report.added?.length) {
			try {
				app.playlists.markUsed(owner, row.id, app.now());
			} catch {
				/* best effort */
			}
		}
		return apiOk(report);
	});
