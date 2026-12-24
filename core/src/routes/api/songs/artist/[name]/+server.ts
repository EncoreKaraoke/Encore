// ENC-NGSR-005 GET /api/songs/artist/{name} -> ApiOk<ArtistSongs>: the artist's songs here (as Go to the artist names
// them, the confirmed artist first), ready ones first. Joined; 404 for an artist with no song here.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, songAnswer } from '$lib/server/songs/http';
import { artistRead } from '$lib/server/songs/reads';

export const GET: RequestHandler = (event) =>
	asCaller(event, () => songAnswer(artistRead(event, event.params.name ?? '')));
