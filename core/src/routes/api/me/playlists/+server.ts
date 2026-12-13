// D-08 GET /api/me/playlists?songId= -> ApiOk<PlaylistSummary[]>: the caller's playlists, newest change first.
// D-08 POST /api/me/playlists { name } -> ApiOk<PlaylistSummary>: a new empty playlist (G-14).
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { asCaller } from '$lib/server/playlists/http';
import { playlistName, summaries } from '$lib/server/playlists/service';
import { heldRead } from '$lib/server/fixture-fault';
import { playlistList } from '$lib/server/playlists/reads';
import { readResponse } from '$lib/server/reads/result';

export const GET: RequestHandler = (event) =>
	heldRead(event.locals) ??
	asCaller(event, 'read', () => readResponse(playlistList(event, event.url.searchParams.get('songId'))));

export const POST: RequestHandler = (event) =>
	asCaller(event, 'write', async (app, owner) => {
		const body = await readJsonBody(event.request);
		if (!body) return apiFail(400, 'bad_request');
		const name = playlistName(body.name);
		if (name === null) return apiFail(400, 'bad_request');
		return apiOk(summaries(app, owner.singerId, [app.playlists.create(owner, name, app.now())])[0]);
	});
