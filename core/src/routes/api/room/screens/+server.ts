// D-28: GET /api/room/screens -> ApiOk<{ screens, midSong }>, every screen but one waiting to be removed. Anyone joined
// reads it; each change is the `screens` room control, under ./[id]. See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { actorOf } from '$lib/server/host-gate';
import { apiFail, apiOk } from '$lib/server/http/api';
import { visibleScreens } from '$lib/server/rooms/screen-removals';

export const GET: RequestHandler = ({ cookies }) => {
	if (!can(actorOf(cookies), 'screens:manage')) return apiFail(401, 'not_joined');
	const screens = getApp().screens;
	return apiOk({ screens: screens ? visibleScreens(screens) : [], midSong: screens?.midSong() ?? false });
};
