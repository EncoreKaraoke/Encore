// D-35 PUT /api/me/nights/keep { keep } -> ApiOk<{ keep }>: Keep my nights, which is "Don't keep my nights" inverted
// (`keep === false` is a `night_opt_outs` row). Your own setting, so no room control or host lock is asked.
import type { RequestHandler } from '@sveltejs/kit';
import { isKeepNightsRequest } from '$lib/contract/nights';
import { apiFail, apiOk } from '$lib/server/http/api';
import { asHistoryCaller, readBody } from '$lib/server/nights/http';

export const PUT: RequestHandler = (event) =>
	asHistoryCaller(event, 'write', async (app, { me, owner }) => {
		const body = await readBody(event.request);
		if (!isKeepNightsRequest(body)) return apiFail(400, 'bad_request');
		const subjects = owner.personId ? [owner.singerId, owner.personId] : [owner.singerId];
		app.nights.setRecording(subjects, body.keep, app.now(), { roomId: me.roomId, owner });
		return apiOk({ keep: app.nights.isRecording([me.id, me.personId]) });
	});
