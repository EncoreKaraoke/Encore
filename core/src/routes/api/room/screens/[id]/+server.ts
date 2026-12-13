// D-41: PATCH /api/room/screens/{id} { name?, shows? } -> ApiOk<Screen> renames a screen or changes what it shows;
// DELETE -> ApiOk<{ undo }> takes it out tonight (`…/restore` lets it back in, all night). Both the `screens` room
// control. See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiFail, apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { screenNamed, screenNotice, screensControl } from '$lib/server/rooms/screens-http';
import { cleanScreenName, screenNameTooLong } from '$lib/server/rooms/tv-screens';
import { SCREEN_SHOWS, type ScreenShows } from '$lib/contract/screens';

/** The restore token the Undo toast spends (`DELETE_UNDO_MS`, 10 s); restore needs none (D-41), so it only names the screen. */
const SCREEN_RESTORE_USE = 'screen-restore';

export const PATCH: RequestHandler = async ({ request, locals, params }) => {
	const c = screensControl(locals.caller);
	if (c instanceof Response) return c;
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	if (body.name !== undefined && (typeof body.name !== 'string' || screenNameTooLong(body.name)))
		return apiFail(400, 'bad_request');
	const name = body.name === undefined ? undefined : cleanScreenName(body.name);
	if (name === null) return apiFail(400, 'bad_request');
	const shows = body.shows === undefined ? undefined : SCREEN_SHOWS.find((s) => s === body.shows);
	if (body.shows !== undefined && !shows) return apiFail(400, 'bad_request');
	if (name === undefined && shows === undefined) return apiFail(400, 'bad_request');
	const screen = screenNamed(c.screens, params.id);
	if (!screen) return apiFail(404, 'not_found');
	// Checked before anything changes, so a refused layout leaves the name as it was too. The main TV shows everything.
	if (shows && shows !== 'all' && screen.main) return apiFail(409, 'stale');
	if (name) c.screens.rename(screen.id, name);
	if (shows) c.screens.setShow(screen.id, shows as ScreenShows);
	return apiOk(screenNamed(c.screens, screen.id));
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	const c = screensControl(locals.caller);
	if (c instanceof Response) return c;
	const screen = screenNamed(c.screens, params.id);
	if (!screen) return apiFail(404, 'not_found');
	// The main TV cannot be taken out; replacing it is pairing another TV (D-28).
	if (c.screens.remove(screen.id, c.by) !== 'ok') return apiFail(409, 'stale');
	screenNotice(c.by, 'remove', screen);
	// shortcut: a restart voids the token as it does every signed one; a restore needs none, so nothing is lost.
	return apiOk({ undo: getApp().signer.sign(SCREEN_RESTORE_USE, { id: screen.id }, 10 * 60_000) });
};
