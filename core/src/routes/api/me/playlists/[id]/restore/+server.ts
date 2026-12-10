// D-08 POST /api/me/playlists/{id}/restore { undo } -> ApiOk<PlaylistSummary>: Undo a delete within 10 s (G-17).
// An expired, used, forged or someone else's token answers 410 undo_expired.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asCaller } from '$lib/server/playlists/http';
import { restorePlaylist, summaries } from '$lib/server/playlists/service';

export const POST: RequestHandler = (event) =>
	asCaller(event, 'write', async (app, owner) => {
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const { undo } = body;
		if (typeof undo !== 'string' || !undo) return apiFail(400, 'bad_request');
		const row = restorePlaylist(app, owner, event.params.id ?? '', undo);
		return row ? apiOk(summaries(app, owner.singerId, [row])[0]) : apiFail(410, 'undo_expired');
	});
