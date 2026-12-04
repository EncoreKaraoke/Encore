// D-28, T-16: POST /api/room/screens/{id}/reload sends that screen `event tv.reload { id, at, by }`, and it reloads its
// page. A screen away tonight gets one queued reload at its next connect (D-47). The `screens` room control.
import type { RequestHandler } from '@sveltejs/kit';
import { adminError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const c = screensControl(cookies);
	if (c instanceof Response) return c;
	return c.screens.reload(params.id ?? '', c.by) === 'unknown' ? adminError(404, 'unknown screen') : apiOk({});
};
