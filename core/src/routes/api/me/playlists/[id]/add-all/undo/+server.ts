// D-08 POST /api/me/playlists/{id}/add-all/undo { turnIds } -> ApiOk<null>: G-16's Undo takes the batch out of the
// line in one step, all or nothing (#5456). A turn gone or on stage stays; one that isn't yours is 403 not_yours, and
// nothing is taken out. The list's owner only, as the add is.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { undoAddAll } from '$lib/server/playlists/add-all';
import { asCaller } from '$lib/server/playlists/http';

export const POST: RequestHandler = (event) =>
	asCaller(event, 'write', async (app, owner) => {
		if (!app.playlists.get(owner, event.params.id ?? '')) return apiFail(404, 'not_found');
		const turnIds = (await readJsonBody(event.request))?.turnIds;
		if (!Array.isArray(turnIds) || !turnIds.every((id) => typeof id === 'string')) return apiFail(400, 'bad_request');
		return undoAddAll(app, owner.singerId, turnIds) ? apiOk(null) : apiFail(403, 'not_yours');
	});
