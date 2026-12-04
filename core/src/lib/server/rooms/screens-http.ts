// What every `/api/room/screens/{id}…` handler checks first (D-28): the `screens` room control, a box that serves
// screens, and who is asking, for the removed screen's T-15 line. See docs/SERVER.md#screens.
import type { Cookies } from '@sveltejs/kit';
import type { PersonRef } from '../../contract/roles';
import { getApp } from '../app';
import { adminError, joinedSingerId } from '../host-gate';
import { roomGate, roomGateRefusal } from './room-gate';
import type { ScreensControl } from './tv-screens';

export function screensControl(cookies: Pick<Cookies, 'get'>): { screens: ScreensControl; by: PersonRef } | Response {
	const app = getApp();
	const singerId = joinedSingerId(cookies);
	// Anyone joined, unless the room's host locked it. An admin session alone grants nothing here (API-07).
	const gate = roomGate(app, singerId, 'screens');
	if (!gate.ok) return roomGateRefusal(gate);
	if (!app.screens) return adminError(503, 'screens are not served here');
	const singer = app.singers.byId(singerId!);
	const by: PersonRef = singer?.personId ? { singerId: singer.id, personId: singer.personId } : { singerId: singerId! };
	return { screens: app.screens, by };
}

/** The screen `id` names, or a 404 for one not open. */
export function screenNamed(screens: ScreensControl, id: string | undefined) {
	return screens.list().find((s) => s.id === id) ?? null;
}
