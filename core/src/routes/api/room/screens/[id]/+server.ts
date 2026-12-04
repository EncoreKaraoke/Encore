// D-28: PATCH /api/room/screens/{id} { name?, shows?: 'all' | 'board' | 'words' } renames a screen or changes what it
// shows; DELETE removes it once the Undo window passes (`…/restore` takes it back). Both the `screens` room control.
// See docs/SERVER.md#screens.
import type { RequestHandler } from '@sveltejs/kit';
import { adminError } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { readJsonBody } from '$lib/server/http/json-body';
import { screenRemovals } from '$lib/server/rooms/screen-removals';
import { screenNamed, screensControl } from '$lib/server/rooms/screens-http';
import { cleanScreenName } from '$lib/server/rooms/tv-screens';
import { DELETE_UNDO_MS, type TvShow } from '$lib/contract';

/** D-28's `shows` as the screen's layout: `all` is the whole stage. */
const SHOWS: Record<string, TvShow> = { all: 'everything', board: 'board', words: 'words' };

export const PATCH: RequestHandler = async ({ request, cookies, params }) => {
	const c = screensControl(cookies);
	if (c instanceof Response) return c;
	const body = await readJsonBody(request);
	const name = body.name === undefined ? undefined : cleanScreenName(body.name);
	const shows = body.shows === undefined ? undefined : SHOWS[String(body.shows)];
	if (name === null) return adminError(400, 'a name is required');
	if (shows === undefined && body.shows !== undefined)
		return adminError(400, "shows must be 'all', 'board' or 'words'");
	if (name === undefined && shows === undefined) return adminError(400, 'name or shows is required');
	const view = screenNamed(c.screens, params.id);
	if (!view) return adminError(404, 'unknown screen');
	// Checked before anything changes, so a refused layout leaves the name as it was too. The TV shows everything.
	if (shows && shows !== 'everything' && view.isTv)
		return adminError(409, 'the TV shows everything', { reason: 'is-tv' });
	if (name) c.screens.rename(view.id, name);
	if (shows && !view.isTv) c.screens.setShow(view.id, shows);
	return apiOk({ ...(name ? { name } : {}), ...(body.shows !== undefined ? { shows: body.shows } : {}) });
};

export const DELETE: RequestHandler = async ({ cookies, params }) => {
	const c = screensControl(cookies);
	if (c instanceof Response) return c;
	// Checked now, removed after the Undo window: the room's TV can never be, and an unknown id is 404 at once.
	const view = screenNamed(c.screens, params.id);
	if (!view) return adminError(404, 'unknown screen');
	if (!view.canRemove) return adminError(409, 'the TV cannot be removed', { reason: 'is-tv' });
	screenRemovals(c.screens).schedule(view.id, c.by);
	return apiOk({ pending: true, undoMs: DELETE_UNDO_MS });
};
