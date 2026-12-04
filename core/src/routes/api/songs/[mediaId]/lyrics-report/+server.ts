// D-29 POST /api/songs/{mediaId}/lyrics-report { kind, note? } -> ApiOk<{}>: a joined guest says a song's lyrics
// are wrong. One open report per person per song; a second answers 409 duplicate (the phone shows it as sent).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { LYRICS_REPORT_KINDS, LyricsReports, NOTE_MAX } from '$lib/server/songs/lyrics-reports';
import type { LyricsReportKind } from '$lib/contract';

export const POST: RequestHandler = async ({ request, cookies, params }) => {
	const app = getApp();
	const singer = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	if (!singer) return apiFail(401, 'not_joined');
	const body = await readJsonBody(request);
	const kind = body.kind as LyricsReportKind;
	if (!LYRICS_REPORT_KINDS.includes(kind)) return apiFail(400, 'bad_request');
	if (body.note !== undefined && typeof body.note !== 'string') return apiFail(400, 'bad_request');
	const note = (body.note ?? '').trim();
	if (note.length > NOTE_MAX) return apiFail(400, 'bad_request');
	const mediaId = params.mediaId ?? '';
	if (!app.media.byId(mediaId)) return apiFail(404, 'not_found');
	const by = { singerId: singer.id, personId: singer.personId };
	const made = new LyricsReports(app.db).open(mediaId, by, kind, note || null, app.now());
	return made === 'duplicate' ? apiFail(409, 'duplicate') : apiOk({});
};
