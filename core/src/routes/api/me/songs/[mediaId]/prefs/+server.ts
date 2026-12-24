// NEW-05 PUT /api/me/songs/{mediaId}/prefs `SongPrefs` -> ApiOk<SongPrefs>: the key and guide your next add of the
// song uses, over your last performance's. Yours only; a kept phone saves it for the person. See
// docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { isSongPrefs, type SongPrefs } from '$lib/contract/nights';
import { apiFail, apiOk } from '$lib/server/http/api';
import { asHistoryCaller, BAD, readBody } from '$lib/server/nights/http';

export const PUT: RequestHandler = (event) =>
	asHistoryCaller(event, 'write', async (app, { owner }) => {
		// Only a song the library holds, so a caller can't fill the table with ids that name nothing. First, so an
		// unknown song is 404 whatever the body (XR-API-04).
		const mediaId = event.params.mediaId!;
		if (!app.mediaById.has(mediaId)) return apiFail(404, 'not_found');
		const body = await readBody(event.request);
		if (body === BAD || !isSongPrefs(body)) return apiFail(400, 'bad_request');
		const prefs: SongPrefs = { keyShift: body.keyShift, guideLevel: body.guideLevel };
		app.nights.prefs.set(owner, mediaId, prefs, app.now());
		return apiOk(prefs);
	});
