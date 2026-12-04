// D-28: POST /api/room/screens/{id}/make-tv makes that screen the room's TV. Never mid-song (owner ruling, proposal 34),
// and only a screen with a cookie can hold the seat. The `screens` room control; no client calls it this phase.
import type { RequestHandler } from '@sveltejs/kit';
import { adminError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { screensControl } from '$lib/server/rooms/screens-http';

export const POST: RequestHandler = async ({ cookies, params }) => {
	const c = screensControl(cookies);
	if (c instanceof Response) return c;
	const r = c.screens.makeTv(params.id ?? '');
	if (r === 'unknown') return adminError(404, 'unknown screen');
	if (r !== 'ok') return adminError(409, 'this screen cannot be made the TV now', { reason: r });
	return apiOk({});
};
