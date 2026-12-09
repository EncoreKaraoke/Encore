// D-08 GET    /api/me/playlists/{id} -> ApiOk<Playlist> (G-13).
// D-08 PATCH  /api/me/playlists/{id} { name? } -> ApiOk<PlaylistSummary>: rename.
// D-08 DELETE /api/me/playlists/{id} -> ApiOk<{ undo }>: gone, and back within 10 s through …/restore (G-17).
// Owner only: someone else's playlist is 404, the same as one that does not exist.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonPatch } from '$lib/server/http/json-body';
import { asCaller } from '$lib/server/playlists/http';
import { deletePlaylist, playlistName, playlistOf, summaries } from '$lib/server/playlists/service';
import { heldRead } from '$lib/server/fixture-fault';

export const GET: RequestHandler = (event) =>
	heldRead(event.locals) ??
	asCaller(event, 'read', (app, owner) => {
		const row = app.playlists.get(owner, event.params.id ?? '');
		return row ? apiOk(playlistOf(app, row, owner.singerId)) : apiFail(404, 'not_found');
	});

export const PATCH: RequestHandler = (event) =>
	asCaller(event, 'write', async (app, owner) => {
		const body = await readJsonPatch(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const id = event.params.id ?? '';
		const name = body.name === undefined ? undefined : playlistName(body.name);
		if (name === null) return apiFail(400, 'bad_request');
		const row = name === undefined ? app.playlists.get(owner, id) : app.playlists.rename(owner, id, name, app.now());
		return row ? apiOk(summaries(app, owner.singerId, [row])[0]) : apiFail(404, 'not_found');
	});

export const DELETE: RequestHandler = (event) =>
	asCaller(event, 'write', (app, owner) => {
		const undo = deletePlaylist(app, owner, event.params.id ?? '');
		return undo ? apiOk({ undo }) : apiFail(404, 'not_found');
	});
