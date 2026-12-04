// D-28, T-16: POST /api/room/screens/{id}/reload sends that screen `event tv.reload`, and it reloads its page. The
// `screens` room control. shortcut: a screen not connected now is 404; D-47 queues one reload for its next hello.
import type { RequestHandler } from '@sveltejs/kit';
import { adminError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const c = screensControl(cookies);
	if (c instanceof Response) return c;
	return c.screens.reload(params.id ?? '') ? apiOk({}) : adminError(404, 'unknown screen');
};
