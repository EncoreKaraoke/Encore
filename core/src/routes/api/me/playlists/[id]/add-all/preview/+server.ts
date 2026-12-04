// D-08 POST /api/me/playlists/{id}/add-all/preview -> ApiOk<AddAllReport> (G-16). The owner's only: anyone else's
// playlist is 404 not_found (DL-OWN-07).
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { addAllPreview } from '$lib/server/playlists/add-all';
import { asCaller } from '$lib/server/playlists/http';

export const POST: RequestHandler = (event) =>
	asCaller(event, 'read', (app, owner) => {
		const row = app.playlists.get(owner, event.params.id ?? '');
		return row ? apiOk(addAllPreview(app, row, owner.singerId)) : apiFail(404, 'not_found');
	});
