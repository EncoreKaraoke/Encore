// D-41: POST /api/room/screens/{id}/resync -> ApiOk<Screen> ("Fix" on a screen running behind): `syncing` at once, its
// scene and the clock re-sent, settling within 2 s. A second one while `syncing` answers the screen as it is. `409
// stale` for a screen whose socket is down. The `screens` room control. See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { screenNamed, screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ locals, params }) => {
	const c = screensControl(locals.caller);
	if (c instanceof Response) return c;
	const r = c.screens.resync(params.id ?? '');
	if (r === 'unknown') return apiFail(404, 'not_found');
	if (r === 'down') return apiFail(409, 'stale');
	return apiOk(screenNamed(c.screens, params.id));
};
