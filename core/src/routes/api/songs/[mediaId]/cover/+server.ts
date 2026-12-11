// GET /api/songs/{mediaId}/cover -> the song's cover image (#5484), served by the box so a phone never reaches the
// image host. Joined; keyed by song id, never a caller-named URL. 404 for no such song or one with no cover.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, missingSong } from '$lib/server/songs/http';
import { coverOf } from '$lib/server/songs/catalog';
import { serveCover } from '$lib/server/media/thumbs';

export const GET: RequestHandler = (event) =>
	asCaller(event, (app, caller) => {
		const url = coverOf(app, caller, event.params.mediaId ?? '');
		if (url === null) return missingSong(app);
		return url ? serveCover(url) : fail(404, 'not_found');
	});
