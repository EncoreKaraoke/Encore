// D-47: GET /api/tv/turns/{turnId}/lyrics, the TV's `now.lyricsUrl`. The turn's lyrics as a `LyricDoc`, each line
// stamped with its duet part for this turn. Only for the turn on stage or the next one (403 otherwise); 404 when the
// song has no lyrics, which the TV shows as its no-lyrics state. A screen is not a person, so no join is asked.
import { json, type RequestHandler } from '@sveltejs/kit';
import { isWaiting } from '$lib/contract';
import { apiFail } from '$lib/server/http/api';
import { getApp } from '$lib/server/app';
import { lyricDocFor, lyricsVersion } from '$lib/server/tv/lyric-doc';
import { secretMediaFor } from '$lib/server/realtime/surprise';

export const GET: RequestHandler = async ({ params }) => {
	const app = getApp();
	const { entries, playback } = app.state;
	const next = entries.filter(isWaiting).sort((a, b) => a.rotationSeq - b.rotationSeq)[0];
	const onStage = params.turnId === playback.currentEntryId;
	const entry = onStage
		? entries.find((e) => e.id === playback.currentEntryId)
		: next?.id === params.turnId
			? next
			: undefined;
	if (!entry) return apiFail(403, 'forbidden');
	// A surprise still hidden from the room is hidden here too: the route asks no session, and every phone knows the
	// next turn's id. The one on stage is revealed.
	if (!onStage && secretMediaFor(entries, undefined, app.surpriseHolds.live(app.now())).has(entry.mediaId))
		return apiFail(403, 'forbidden');
	const media = app.mediaById.get(entry.mediaId);
	if (!media?.lyricsRef) return apiFail(404, 'not_found');
	const body = await app.mediaStore.get(media.lyricsRef);
	const raw = body ? await new Response(body).json().catch(() => null) : null;
	const partner = entry.duet?.state === 'joined' && entry.partnerId ? { singerId: entry.partnerId } : null;
	const version = lyricsVersion(`${media.lyricsRef}:${media.lyricsEditRev ?? 0}:${media.lyricsOffsetMs ?? 0}`);
	const doc = lyricDocFor(
		raw,
		{ singer: { singerId: entry.singerId }, partner },
		{ id: media.id, version, offsetMs: media.lyricsOffsetMs }
	);
	return doc ? json(doc) : apiFail(404, 'not_found');
};
