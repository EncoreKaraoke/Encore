// D-36 GET /api/songs/{mediaId} -> ApiOk<SongDetail> (G-10): the song whatever its state, the caller's playlists
// that hold it, and three ready alternatives for a song that can't be made. Joined; 404 for no such song, or 503
// starting while boot is still putting songs back from their sidecars (#3451).
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, songAnswer } from '$lib/server/songs/http';
import { songRead } from '$lib/server/songs/reads';

export const GET: RequestHandler = (event) =>
	asCaller(event, () => songAnswer(songRead(event, event.params.mediaId ?? '')));
