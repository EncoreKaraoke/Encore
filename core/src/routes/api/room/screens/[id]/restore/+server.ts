// D-28: POST /api/room/screens/{id}/restore takes back a removal still inside its Undo window; `410 undo_expired`
// once the screen is gone. The `screens` room control. See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { adminError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { screenRemovals } from '$lib/server/rooms/screen-removals';
import { screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const c = screensControl(cookies);
	if (c instanceof Response) return c;
	return screenRemovals(c.screens).undo(params.id ?? '') ? apiOk({}) : adminError(410, 'too late; that screen is gone');
};
