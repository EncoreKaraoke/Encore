// Removing someone from the room, on the People page (proposal 50). The `people` room control (D-02): anyone joined
// may remove anyone but themselves, unless the room's host locked it; an admin session alone grants nothing (API-07).
// The removal waits out the Undo window, then ends the night as a leave does. See docs/SERVER.md#removing-people.

import { REMOVE_UNDO_MS, type RoomPerson } from '../../contract';
import type { EncoreApp } from '../app';
import type { Actor } from '../capabilities';
import { roomGate } from '../rooms/room-gate';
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

function mayRemove(app: EncoreApp, actor: Actor, targetId: string): boolean {
	if (actor.singerId === targetId) return false;
	return roomGate(app, actor.singerId, 'people').ok;
}

/** The room's members as the People page lists them, minus anyone whose removal is waiting out its Undo. */
export function listPeople(app: EncoreApp, roomId: string, actor: Actor): { here: RoomPerson[]; away: RoomPerson[] } {
	const held = heldOf(app);
	const { here, away } = roomMembership(app, roomId);
	const row = (s: (typeof here)[number]) => ({
		id: s.id,
		displayName: s.displayName,
		color: s.color,
		songs: removableOnLeave(app, s.id).length,
		canRemove: mayRemove(app, actor, s.id)
	});
	return {
		here: here.filter((s) => !held.has(s.id)).map(row),
		away: away.filter((s) => !held.has(s.id)).map(row)
	};
}

/** `locked` is the `people` control refused: not joined, or the room's host locked it. */
export type RemoveRefusal = 'unknown' | 'self' | 'locked';

/** Starts the Undo window for removing `targetId` from `roomId`, here or away. Membership is read now, on the server. */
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
	if (!mayRemove(app, actor, targetId)) return { refused: 'locked' };

	const held = heldOf(app);
	if (!held.has(targetId)) {
		const timer = setTimeout(() => finishRemove(app, targetId), holdMs);
		held.set(targetId, { timer, by: { singerId: actor.singerId, host: actor.host } });
	}
	return { held: true };
}

/** Cancels a removal still in its window: whoever asked for it, or anyone the `people` control lets in. */
export function undoRemove(app: EncoreApp, actor: Actor, targetId: string): 'undone' | 'gone' | 'forbidden' {
	const held = heldOf(app);
	const h = held.get(targetId);
	if (!h) return 'gone';
	const asker = Boolean(actor.singerId) && h.by.singerId === actor.singerId;
	if (!asker && !roomGate(app, actor.singerId, 'people').ok) return 'forbidden';
	clearTimeout(h.timer);
	held.delete(targetId);
	return 'undone';
}

function finishRemove(app: EncoreApp, targetId: string): void {
	const h = heldOf(app).get(targetId);
	heldOf(app).delete(targetId);
	if (!h) return;
	doLeave(app, targetId);
	app.singers.endSession(targetId);
	app.releaseSinger?.(targetId);
	app.publish({ type: 'singer:left', singerId: targetId });
}
