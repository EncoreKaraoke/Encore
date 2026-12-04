// D-35 DELETE /api/me/history {} -> ApiOk<{ deleted }>: Delete history (G-37), a kept phone's. Your turns in ended
// nights go, with the nights left empty and "You sang last time" (D-10); tonight's stay for the room's recap and are
// dropped when the night ends. Playlists and the account are untouched. See docs/SERVER.md#your-night.
import type { RequestHandler } from '@sveltejs/kit';
import { isEmptyRequest, type DeletedHistory } from '$lib/contract/nights';
import { apiFail, apiOk } from '$lib/server/http/api';
import { asHistoryCaller, BAD, readBody } from '$lib/server/nights/http';

export const DELETE: RequestHandler = (event) =>
	asHistoryCaller(event, 'kept', async (app, { me, owner }) => {
		const body = await readBody(event.request);
		if (body === BAD || !isEmptyRequest(body)) return apiFail(400, 'bad_request');
		return apiOk<DeletedHistory>({ deleted: app.nights.deleteFor(owner, me.roomId, app.now()) });
	});
