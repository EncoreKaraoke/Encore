// D-28, T-16: POST /api/room/screens/{id}/reload sends that screen `event tv.reload { id, at, by }`, and it reloads its
// page. A screen away tonight gets one queued reload at its next connect (D-47). The `screens` room control.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ locals, params }) => {
	const c = screensControl(locals.caller);
	if (c instanceof Response) return c;
	return c.screens.reload(params.id ?? '', c.by) === 'unknown' ? apiFail(404, 'not_found') : apiOk({});
};
