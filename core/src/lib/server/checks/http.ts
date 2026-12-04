// D-13's routes share these: who is asking, and hiding a check for the room. See docs/SERVER.md#setup-checks.
import type { Cookies } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import { adminVia, joinedSingerId } from '../host-gate';
import type { CheckId, PersonRef } from '../../contract';

/** The joined singer as a PersonRef, from the session cookie only. */
export function callerOf(app: EncoreApp, cookies: Pick<Cookies, 'get'>): PersonRef | null {
	const singerId = joinedSingerId(cookies);
	if (!singerId) return null;
	const personId = app.singers.byId(singerId)?.personId;
	return personId ? { singerId, personId } : { singerId };
}

export const isAdmin = (cookies: Pick<Cookies, 'get'>) => adminVia(cookies) !== null;

/** Skip for tonight: stored with who and when, said on the TV for a box check, pushed to the room. */
export async function hideForRoom(app: EncoreApp, id: CheckId, by: PersonRef, at: number): Promise<void> {
	app.checks.marks.hide(app.activeRoomId, id, { by, at });
	const check = (await app.checks.refresh(app)).find((c) => c.id === id);
	// A check that is ready has nothing to hide (its mark is already gone), so the TV says nothing.
	if (check?.box && check.hiddenForRoom)
		app.roomChanged?.({ key: 'notice.box-hidden', by, what: id, at: new Date(at).toISOString() });
}

/** D-14 Ask the admin: stored with who and when, so the admin sees it at their next sign-in, and pushed to the room.
 *  shortcut: no admin socket hears it until the admin channel (ENC-API-092) reads stored asks into Needs you. */
export async function askAdmin(app: EncoreApp, id: CheckId, by: PersonRef, at: number): Promise<void> {
	app.checks.marks.ask(app.activeRoomId, id, { by, at });
	await app.checks.refresh(app);
}

/** D-14: the admin marked an ask seen; it leaves Needs you and the check's line. */
export async function askSeen(app: EncoreApp, id: CheckId): Promise<void> {
	app.checks.marks.unask(app.activeRoomId, id);
	await app.checks.refresh(app);
}

export async function showForRoom(app: EncoreApp, id: CheckId): Promise<void> {
	app.checks.marks.unhide(app.activeRoomId, id);
	await app.checks.refresh(app);
}
