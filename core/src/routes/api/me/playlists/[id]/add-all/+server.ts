// D-08 POST /api/me/playlists/{id}/add-all { confirm: true } -> ApiOk<AddAllReport> + the line's deltas: what fits now
// goes into the caller's picks. The owner's only: anyone else's playlist is 404 not_found (DL-OWN-07). Not idempotent:
// the client refuses it offline (D-08).
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { addAll } from '$lib/server/playlists/add-all';
import { asCaller } from '$lib/server/playlists/http';

export const POST: RequestHandler = (event) =>
	asCaller(event, 'write', async (app, owner) => {
		const row = app.playlists.get(owner, event.params.id ?? '');
		if (!row) return apiFail(404, 'not_found');
		if ((await readJsonBody(event.request))?.confirm !== true) return apiFail(400, 'bad_request');
		return apiOk(addAll(app, row, owner.singerId));
	});
