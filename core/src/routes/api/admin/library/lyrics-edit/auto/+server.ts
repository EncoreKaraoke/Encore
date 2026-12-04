// POST /api/admin/library/lyrics-edit/auto (D-03) — { mediaId, rev } -> back to automatic lyrics: the admin's words
// and pick are dropped (and kept for Undo). Admin only. See docs/SERVER.md#lyrics-fixes.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError } from '$lib/server/host-gate';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { requestLyricsAuto } from '$lib/server/jobs/lyrics-edit';
import { finish, refusal, refuseNonHost } from '../respond';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const denied = refuseNonHost(cookies);
	if (denied) return denied;
	const app = getApp();
	const body = await readJsonBody(request);
	const mediaId = requiredString(body, 'mediaId');
	if (!mediaId) return adminError(400, 'mediaId required');
	if (typeof body.rev !== 'number') return adminError(400, 'rev required');

	const singer = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	const result = requestLyricsAuto(mediaId, body.rev, app, singer?.id);
	if (typeof result === 'string') return refusal(result);
	return finish(app, mediaId, result);
};
