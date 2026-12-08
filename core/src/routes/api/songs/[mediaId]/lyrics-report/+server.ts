// D-29 POST /api/songs/{mediaId}/lyrics-report { kind, note?, line? } -> ApiOk<{}>: a joined guest says a song's
// lyrics are wrong, and from the song, on which line. One open report per person per song; a second answers 409 duplicate (the phone shows it as sent).
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { LINE_MAX, LYRICS_REPORT_KINDS, LyricsReports, NOTE_MAX } from '$lib/server/songs/lyrics-reports';
import type { LyricsReportKind } from '$lib/contract';
import { BUCKET_REFILL_MS, LoginGuard } from '$lib/server/people/accounts';
import { codePoints } from '$lib/server/secret-text';

// The login bucket (10, one back every 6 s), keyed by singer id: one per process, shared by every phone.
const reportWrites = new LoginGuard();

export const POST: RequestHandler = async ({ request, cookies, params }) => {
	const app = getApp();
	const singer = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	if (!singer) return apiFail(401, 'not_joined');
	// 03's usual write cap: 10 a minute per singer, one back every 6 s.
	if (!reportWrites.take(singer.id, app.now()))
		return apiFail(429, 'rate_limited', true, { 'Retry-After': String(BUCKET_REFILL_MS / 1000) });
	const body = await readJsonBody(request);
	const kind = body.kind as LyricsReportKind;
	if (!LYRICS_REPORT_KINDS.includes(kind)) return apiFail(400, 'bad_request');
	if (body.note !== undefined && typeof body.note !== 'string') return apiFail(400, 'bad_request');
	const note = (body.note ?? '').trim();
	if (codePoints(note) > NOTE_MAX) return apiFail(400, 'bad_request');
	if (body.line !== undefined && typeof body.line !== 'string') return apiFail(400, 'bad_request');
	const line = [...(body.line ?? '').trim()].slice(0, LINE_MAX).join('');
	const mediaId = params.mediaId ?? '';
	if (!app.media.byId(mediaId)) return apiFail(404, 'not_found');
	const by = { singerId: singer.id, personId: singer.personId };
	const made = new LyricsReports(app.db).open(mediaId, by, kind, note || null, app.now(), line || null);
	return made === 'duplicate' ? apiFail(409, 'duplicate') : apiOk({});
};
