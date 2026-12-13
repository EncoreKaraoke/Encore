// D-28: POST /api/room/screens/{id}/make-tv makes that screen the room's TV. Never mid-song (owner ruling, proposal 34),
// and only a screen with a cookie can hold the seat. The `screens` room control; no client calls it this phase.
import type { RequestHandler } from '@sveltejs/kit';
import { apiFail, apiOk } from '$lib/server/http/api';
import { screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ locals, params }) => {
	const c = screensControl(locals.caller);
	if (c instanceof Response) return c;
	const r = c.screens.makeTv(params.id ?? '');
	if (r === 'unknown') return apiFail(404, 'not_found');
	if (r !== 'ok') return apiFail(409, 'stale', false, undefined, { reason: r });
	return apiOk({});
};
