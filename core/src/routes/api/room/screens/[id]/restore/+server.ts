// D-41: POST /api/room/screens/{id}/restore { undo? } -> ApiOk<Screen> lets a screen taken out tonight back in, all
// night, with or without the toast's `undo` (C-08 "Let it back in"). `409 stale` for a screen that is not removed. The
// `screens` room control. See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { screenNamed, screenNotice, screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ request, locals, params }) => {
	const c = screensControl(locals.caller);
	if (c instanceof Response) return c;
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	const { undo } = body;
	if (undo !== undefined && typeof undo !== 'string') return apiFail(400, 'bad_request');
	const r = c.screens.restore(params.id ?? '');
	if (r === 'unknown') return apiFail(404, 'not_found');
	if (r === 'not-removed') return apiFail(409, 'stale');
	const screen = screenNamed(c.screens, params.id)!;
	screenNotice(c.by, 'restore', screen);
	return apiOk(screen);
};
