// Removing someone from the room, on the People page (proposal 50). Anyone joined may remove someone who is away; the
// host may remove anyone. The removal waits out the Undo window, then ends the night as a leave does.
// See docs/SERVER.md#removing-people.

import { REMOVE_UNDO_MS, type RoomPerson } from '../../contract';
import type { EncoreApp } from '../app';
import { can, type Actor } from '../capabilities';
import { roomMembership } from './join';
import { doLeave, removableOnLeave } from './leave';

// A little past the phone's toast, so an Undo tapped as it closes still lands.
const UNDO_GRACE_MS = 2_000;

interface Held {
	timer: ReturnType<typeof setTimeout>;
	by: Actor;
}

const heldByApp = new WeakMap<EncoreApp, Map<string, Held>>();
function heldOf(app: EncoreApp): Map<string, Held> {
	let held = heldByApp.get(app);
	if (!held) heldByApp.set(app, (held = new Map()));
	return held;
}

function mayRemove(actor: Actor, targetId: string, here: boolean): boolean {
	if (actor.singerId === targetId) return false;
	return can(actor, 'people:remove-any') || (!here && can(actor, 'people:remove-away'));
}

/** The room's members as the People page lists them, minus anyone whose removal is waiting out its Undo. */
export function listPeople(app: EncoreApp, roomId: string, actor: Actor): { here: RoomPerson[]; away: RoomPerson[] } {
	const held = heldOf(app);
	const { here, away } = roomMembership(app, roomId);
	// Someone back during a guest's removal is here now: drop the hold at once, so no list hides them (#1614).
	for (const s of here) {
		const h = held.get(s.id);
		if (h && !can(h.by, 'people:remove-any')) {
			clearTimeout(h.timer);
			held.delete(s.id);
		}
	}
	const row = (isHere: boolean) => (s: (typeof here)[number]) => ({
		id: s.id,
		displayName: s.displayName,
		color: s.color,
		songs: removableOnLeave(app, s.id).length,
		canRemove: mayRemove(actor, s.id, isHere)
	});
	return {
		here: here.filter((s) => !held.has(s.id)).map(row(true)),
		away: away.filter((s) => !held.has(s.id)).map(row(false))
	};
}

export type RemoveRefusal = 'unknown' | 'self' | 'here';

/** Starts the Undo window for removing `targetId` from `roomId`. Whether they are here is read now, on the server. */
export function requestRemove(
	app: EncoreApp,
	roomId: string,
	actor: Actor,
	targetId: string,
	holdMs = REMOVE_UNDO_MS + UNDO_GRACE_MS
): { refused: RemoveRefusal } | { held: true } {
	const { here, away } = roomMembership(app, roomId);
	const isHere = here.some((s) => s.id === targetId);
	if (!isHere && !away.some((s) => s.id === targetId)) return { refused: 'unknown' };
	if (actor.singerId === targetId) return { refused: 'self' };
	if (!mayRemove(actor, targetId, isHere)) return { refused: 'here' };

	const held = heldOf(app);
	if (!held.has(targetId)) {
		const timer = setTimeout(() => finishRemove(app, targetId), holdMs);
		held.set(targetId, { timer, by: { singerId: actor.singerId, host: actor.host } });
	}
	return { held: true };
}

/** Cancels a removal still in its window. Only whoever asked for it, or the host, may. */
export function undoRemove(app: EncoreApp, actor: Actor, targetId: string): 'undone' | 'gone' | 'forbidden' {
	const held = heldOf(app);
	const h = held.get(targetId);
	if (!h) return 'gone';
	const asker = Boolean(actor.singerId) && h.by.singerId === actor.singerId;
	if (!asker && !can(actor, 'people:remove-any')) return 'forbidden';
	clearTimeout(h.timer);
	held.delete(targetId);
	return 'undone';
}

function finishRemove(app: EncoreApp, targetId: string): void {
	const h = heldOf(app).get(targetId);
	heldOf(app).delete(targetId);
	// Someone who came back during the window is here now, and only the host removes someone who is here.
	if (!h || (!can(h.by, 'people:remove-any') && app.presence.online().includes(targetId))) return;
	doLeave(app, targetId);
	app.singers.endSession(targetId);
	app.releaseSinger?.(targetId);
	app.publish({ type: 'singer:left', singerId: targetId });
}
