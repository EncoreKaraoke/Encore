// D-13's routes share these: who is asking, and hiding a check for the room. See docs/SERVER.md#setup-checks.
import type { ChecksDeps } from './deps';
import type { Caller } from '../http/caller';
import type { CheckId, PersonRef } from '../../contract';

/** The joined singer (`locals.caller.singer`) as a PersonRef, or null. */
export function joinedRef(caller: Pick<Caller, 'singer'>): PersonRef | null {
	const me = caller.singer;
	if (!me) return null;
	return me.personId ? { singerId: me.id, personId: me.personId } : { singerId: me.id };
}

/** Skip for tonight: stored with who and when, said on the TV for a box check, pushed to the room. */
export async function hideForRoom(app: ChecksDeps, id: CheckId, by: PersonRef, at: number): Promise<void> {
	app.checks.marks.hide(app.activeRoomId, id, { by, at });
	const check = (await app.checks.refresh(app)).find((c) => c.id === id);
	// A check that is ready has nothing to hide (its mark is already gone), so the TV says nothing.
	if (check?.box && check.hiddenForRoom)
		app.outbox.roomChanged({ key: 'notice.box-hidden', by, what: id, at: new Date(at).toISOString() });
}

/** D-14 Ask the admin: stored with who and when, so the admin sees it at their next sign-in, and pushed to the room.
 *  shortcut: no admin socket hears it until the admin channel (ENC-API-092) reads stored asks into Needs you. */
export async function askAdmin(app: ChecksDeps, id: CheckId, by: PersonRef, at: number): Promise<void> {
	app.checks.marks.ask(app.activeRoomId, id, { by, at });
	await app.checks.refresh(app);
}

export async function showForRoom(app: ChecksDeps, id: CheckId): Promise<void> {
	app.checks.marks.unhide(app.activeRoomId, id);
	await app.checks.refresh(app);
}
