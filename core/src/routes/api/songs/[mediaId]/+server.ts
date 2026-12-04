// D-36 GET /api/songs/{mediaId} -> ApiOk<SongDetail> (G-10): the song whatever its state, the caller's playlists
// that hold it, and three ready alternatives for a song that can't be made. Joined; 404 for no such song.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, ok } from '$lib/server/songs/http';
import { songDetail } from '$lib/server/songs/catalog';

export const GET: RequestHandler = (event) =>
	asCaller(event, (app, caller) => {
		const detail = songDetail(app, caller, event.params.mediaId ?? '');
		return detail ? ok(detail) : fail(404, 'not_found');
	});
