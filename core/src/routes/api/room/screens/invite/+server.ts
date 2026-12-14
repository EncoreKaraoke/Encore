// D-41: POST /api/room/screens/invite -> ApiOk<ScreenInvite>: where a second screen joins (C-09). `code` is the
// sheet's caption, not a secret: the URL carries the room's join code (D-19), by the typed address rule (#1791).
// The `screens` room control. See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiOk } from '$lib/server/http/api';
import { joinOrigin, typedOrigin } from '$lib/server/public-origin';
import { screensControl } from '$lib/server/rooms/screens-http';
import type { ScreenInvite } from '$lib/contract/screens';

const INVITE_MS = 10 * 60_000;

export const POST: RequestHandler = async ({ request, url, locals }) => {
	const c = screensControl(locals.caller);
	if (c instanceof Response) return c;
	const app = getApp();
	const code = app.rooms.byId(app.activeRoomId)?.code ?? '';
	// shortcut: the TV page takes the room as `?room=` (there is no `/{code}/tv` route yet); same room, same screen.
	const at = `${typedOrigin(joinOrigin(request, url, app.settings))}/tv${code ? `?room=${encodeURIComponent(code)}` : ''}`;
	const invite: ScreenInvite = {
		code: `TV-${c.screens.screens().filter((s) => s.status !== 'removed').length + 1}`,
		url: at,
		expiresAt: new Date(app.now() + INVITE_MS).toISOString()
	};
	return apiOk(invite);
};
