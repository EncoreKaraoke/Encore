// D-29 POST /api/songs/{mediaId}/lyrics-report { kind, note?, line? } -> ApiOk<{}>: a joined guest says a song's
// lyrics are wrong, and from the song, on which line. One open report per person per song; a second answers 409 duplicate (the phone shows it as sent).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { joinedSinger } from '$lib/server/host-gate';
import { LINE_MAX, LYRICS_REPORT_KINDS, NOTE_MAX } from '$lib/server/songs/lyrics-reports';
import type { LyricsReportKind } from '$lib/contract';
import { takeWrite } from '$lib/server/http/with-caller';
import { BUCKET_REFILL_MS } from '$lib/server/people/accounts';
import { codePoints } from '$lib/server/secret-text';
import { missingSong } from '$lib/server/songs/http';
import { secretMediaFor } from '$lib/server/realtime/surprise';

export const POST: RequestHandler = async ({ request, cookies, params }) => {
	const app = getApp();
	const singer = joinedSinger(cookies);
	if (!singer) return apiFail(401, 'not_joined');
	// 03's usual write cap: 10 a minute per writer, on the one shared bucket (#3839).
	if (!takeWrite(singer, app.now()))
		return apiFail(429, 'rate_limited', true, { 'Retry-After': String(BUCKET_REFILL_MS / 1000) });
	const mediaId = params.mediaId ?? '';
	// The song before the body (#5036). While boot puts songs back from their sidecars, a missing song may only not be
	// back yet (#3451). Another singer's Surprise is no song to this phone, as song detail says (#4569).
	if (!app.media.byId(mediaId) || secretMediaFor(app.state.entries, singer.id).has(mediaId)) return missingSong(app);
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const kind = body.kind as LyricsReportKind;
	if (!LYRICS_REPORT_KINDS.includes(kind)) return apiFail(400, 'bad_request');
	if (body.note !== undefined && typeof body.note !== 'string') return apiFail(400, 'bad_request');
	const note = (body.note ?? '').trim();
	if (codePoints(note) > NOTE_MAX) return apiFail(400, 'bad_request');
	if (body.line !== undefined && typeof body.line !== 'string') return apiFail(400, 'bad_request');
	const line = [...(body.line ?? '').trim()].slice(0, LINE_MAX).join('');
	const by = { singerId: singer.id, personId: singer.personId };
	const made = app.lyricsReports.open(mediaId, by, kind, note || null, app.now(), line || null);
	return made === 'duplicate' ? apiFail(409, 'duplicate') : apiOk({});
};
