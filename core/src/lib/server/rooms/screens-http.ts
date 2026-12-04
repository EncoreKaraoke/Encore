// What every `/api/room/screens/{id}…` handler checks first (D-28, D-41): the `screens` room control, a box that serves
// screens, and who is asking, for the removed screen's T-15 line and `notice.screen`. See docs/SERVER.md#screens.
import type { Cookies } from '@sveltejs/kit';
import type { PersonRef } from '../../contract/roles';
import type { Screen } from '../../contract/screens';
import { getApp } from '../app';
import { joinedSingerId } from '../host-gate';
import { apiFail } from '../http/api';
import { roomGate, roomGateRefusal } from './room-gate';
import type { ScreensControl } from './tv-screens';

export function screensControl(cookies: Pick<Cookies, 'get'>): { screens: ScreensControl; by: PersonRef } | Response {
	const app = getApp();
	const singerId = joinedSingerId(cookies);
	// Anyone joined, unless the room's host locked it. An admin session alone grants nothing here (API-07).
	const gate = roomGate(app, singerId, 'screens');
	if (!gate.ok) return roomGateRefusal(gate);
	if (!app.screens) return apiFail(503, 'internal', true);
	const singer = app.singers.byId(singerId!);
	const by: PersonRef = singer?.personId ? { singerId: singer.id, personId: singer.personId } : { singerId: singerId! };
	return { screens: app.screens, by };
}

/** The room's screen `id` names tonight, or null. */
export function screenNamed(screens: ScreensControl, id: string | undefined): Screen | null {
	return screens.screens().find((s) => s.id === id) ?? null;
}

/** `notice.screen` (D-41) to the room and the TV, naming who and the screen. */
export function screenNotice(by: PersonRef, what: 'remove' | 'restore', screen: Screen): void {
	const app = getApp();
	const at = new Date(app.now()).toISOString();
	app.roomChanged?.({ key: 'notice.screen', by, what, ...(screen.name ? { name: screen.name } : {}), at });
}
