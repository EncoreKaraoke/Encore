// GET /api/screens -> the room's screens; POST { action: 'rename' | 'remove' | 'undo-remove' | 'tv' | 'show', id,
// name?, show? } acts on one. A remove waits out the Undo window (screen-removals.ts).
// Reading is anyone joined; every action is the `screens` room control (D-02, docs/SERVER.md#screens). A screen becomes the TV mid-song only when
// tapped on it, so 'tv' waits for no song to be current (owner ruling, proposal 34).
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { actorOf, joinedSingerId } from '$lib/server/host-gate';
import { roomGate, roomGateRefusal } from '$lib/server/rooms/room-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { cleanScreenName, parseTvShow } from '$lib/server/rooms/tv-screens';
import { screenRemovals, visibleScreens } from '$lib/server/rooms/screen-removals';
import { DELETE_UNDO_MS } from '$lib/contract';

const forbidden = () => json({ error: 'join the room to manage screens' }, { status: 403 });

export const GET: RequestHandler = ({ cookies }) => {
	if (!can(actorOf(cookies), 'screens:manage')) return forbidden();
	const screens = getApp().screens;
	return json({ screens: screens ? visibleScreens(screens) : [], midSong: screens?.midSong() ?? false });
};

export const POST: RequestHandler = async ({ request, cookies }) => {
	const app = getApp();
	// Every action is the `screens` room control (D-02): anyone joined, unless the room's host locked it. An admin
	// session alone grants nothing here (API-07).
	const gate = roomGate(app, joinedSingerId(cookies), 'screens');
	if (!gate.ok) return roomGateRefusal(gate);
	const screens = app.screens;
	if (!screens) return json({ error: 'screens are not served here' }, { status: 503 });
	const body = await readJsonBody(request);
	const id = requiredString(body, 'id');
	if (!id) return json({ error: 'id required' }, { status: 400 });
	const action = requiredString(body, 'action');

	switch (action) {
		case 'rename': {
			const name = cleanScreenName(body.name);
			if (!name) return json({ error: 'a name is required' }, { status: 400 });
			return screens.rename(id, name) ? json({ ok: true, name }) : json({ error: 'unknown screen' }, { status: 404 });
		}
		case 'remove': {
			// Checked now, removed after the Undo window: the room's TV can never be, and an unknown id is 404 at once.
			const view = screens.list().find((s) => s.id === id);
			if (!view) return json({ error: 'unknown screen' }, { status: 404 });
			if (!view.canRemove) return json({ error: 'the TV cannot be removed', reason: 'is-tv' }, { status: 409 });
			screenRemovals(screens).schedule(id);
			return json({ ok: true, pending: true, undoMs: DELETE_UNDO_MS });
		}
		case 'undo-remove':
			return screenRemovals(screens).undo(id)
				? json({ ok: true })
				: json({ error: 'too late; that screen is gone' }, { status: 409 });
		case 'tv': {
			const r = screens.makeTv(id);
			if (r === 'unknown') return json({ error: 'unknown screen' }, { status: 404 });
			if (r !== 'ok') return json({ error: 'this screen cannot be made the TV now', reason: r }, { status: 409 });
			return json({ ok: true });
		}
		case 'show': {
			const show = parseTvShow(body.show);
			if (!show) return json({ error: 'show must be everything, words or board' }, { status: 400 });
			const r = screens.setShow(id, show);
			if (r === 'unknown') return json({ error: 'unknown screen' }, { status: 404 });
			if (r === 'is-tv') return json({ error: 'the TV shows everything', reason: r }, { status: 409 });
			return json({ ok: true, show });
		}
		default:
			return json({ error: 'unknown action' }, { status: 400 });
	}
};
