// D-47: GET /api/tv/turns/{turnId}/lyrics, the TV's `now.lyricsUrl`. The turn's lyrics as a `LyricDoc`, each line
// stamped with its duet part for this turn. Only for the turn on stage (403 otherwise); 404 when the song has no
// lyrics, which the TV shows as its no-lyrics state. A screen is not a person, so no join is asked.
import { json, type RequestHandler } from '@sveltejs/kit';
import { apiFail } from '$lib/server/http/api';
import { getApp } from '$lib/server/app';
import { lyricDocFor } from '$lib/server/tv/lyric-doc';
import { lyricsVersionOf } from '$lib/server/tv/tv-snapshot';

export const GET: RequestHandler = async ({ params }) => {
	const app = getApp();
	const { entries, playback } = app.state;
	// #3840: only the turn on stage, the one the TV reads; a surprise is revealed once it is there. The route asks no
	// session, so no other turn's words (a surprise's least of all) are served.
	const entry = params.turnId === playback.currentEntryId ? entries.find((e) => e.id === params.turnId) : undefined;
	if (!entry) return apiFail(403, 'forbidden');
	const media = app.mediaById.get(entry.mediaId);
	if (!media?.lyricsRef) return apiFail(404, 'not_found');
	const body = await app.mediaStore.get(media.lyricsRef);
	const raw = body ? await new Response(body).json().catch(() => null) : null;
	const partner = entry.duet?.state === 'joined' && entry.partnerId ? { singerId: entry.partnerId } : null;
	const version = lyricsVersionOf(media);
	const doc = lyricDocFor(
		raw,
		{ singer: { singerId: entry.singerId }, partner },
		{ id: media.id, version, offsetMs: media.lyricsOffsetMs }
	);
	return doc ? json(doc) : apiFail(404, 'not_found');
};
