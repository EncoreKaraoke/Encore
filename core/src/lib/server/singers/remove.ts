// Removing someone from the room (D-24, proposal 50). The `people` room control (D-02): anyone joined may remove anyone
// but themselves, unless the room's host locked it; an admin session alone grants nothing (API-07). The removal is at
// once, and its Undo (`restore`) puts the person and their turns back inside REMOVE_UNDO_MS. See
// docs/SERVER.md#removing-people.

import { REMOVE_UNDO_MS, type QueueEntry, type RoomPerson } from '../../contract';
import type { EncoreApp } from '../app';
import { serverHub } from '../app-wiring';
import type { SingersDeps } from './deps';
import { perApp } from '../per-app';
import { QUEUE_CHANGED } from '../realtime/hub';
import type { Actor } from '../capabilities';
import { handlePlayerCommand } from '../realtime/player';
import { neighboursOf, undoIndex } from '../realtime/line-undo';
import { storedOrder } from '../../contract/queue/rotation';
import { isWaiting } from '../../contract';
import { roomGate } from '../rooms/room-gate';
import { assertNameFree, endLostSeats, NameTakenError, roomMembership } from './join';
import { doLeave, removableOnLeave } from './leave';
import { hashToken } from './repository';

export const RESTORE_USE = 'person-restore';
// A little past the phone's toast, so an Undo tapped as it closes still lands.
const UNDO_GRACE_MS = 2_000;

/** What a restore puts back, kept on the server for the token's life: the token itself carries ids only. */
interface Removed {
	roomId: string;
	displayName: string;
	/** The kept person behind the singer, if any: their phone can rejoin as a new singer inside the window. */
	personId: string | null;
	session: string | null;
	/** The phone joined again in the window, under the session its removal ended (#5301). */
	rejoined?: boolean;
	turns: { entry: QueueEntry; before: { prevId: string | null; nextId: string | null } }[];
	until: number;
}

const removedByApp = perApp('remove.removed', () => new Map<string, Removed>());
function removedOf(app: SingersDeps): Map<string, Removed> {
	const m = removedByApp(app);
	for (const [id, r] of m) if (r.until <= app.now()) m.delete(id);
	return m;
}

/** The night's close: a removal's Undo ends with the night it was made in (#4850). */
export function forgetRemovals(app: SingersDeps): void {
	removedByApp.drop(app);
}

function mayRemove(app: SingersDeps, actor: Actor, targetId: string): boolean {
	if (actor.singerId === targetId) return false;
	return roomGate(app, actor.singerId, 'people').ok;
}

/** The room's members as the People page lists them. */
export function listPeople(app: SingersDeps, roomId: string, actor: Actor): { here: RoomPerson[]; away: RoomPerson[] } {
	const { here, away } = roomMembership(app, roomId);
	const row = (s: (typeof here)[number]) => ({
		id: s.id,
		displayName: s.displayName,
		slot: s.slot,
		songs: removableOnLeave(app, s.id).length,
		canRemove: mayRemove(app, actor, s.id)
	});
	return { here: here.map(row), away: away.map(row) };
}

/** `locked` is the `people` control refused (not joined, or locked by the host), or the skip of their song is. */
export type RemoveRefusal = 'unknown' | 'self' | 'locked' | 'not_yours';

/** Removes `targetId` from `roomId` now, here or away, and returns the restore token. Membership is read on the server.
 *  The singer on stage is skipped first, under D-05's rules for a skip. */
// The whole app: the hub (`serverHub`) is built from all of it, here and in `restorePerson`.
export function removePerson(
	app: EncoreApp,
	roomId: string,
	actor: Actor,
	targetId: string
): { refused: RemoveRefusal } | { undo: string } {
	const { here, away } = roomMembership(app, roomId);
	const target = [...here, ...away].find((s) => s.id === targetId);
	if (!target) return { refused: 'unknown' };
	if (actor.singerId === targetId) return { refused: 'self' };
	if (!mayRemove(app, actor, targetId)) return { refused: 'locked' };

	const stage = app.state.entries.find((e) => e.id === app.state.playback.currentEntryId);
	if (stage?.singerId === targetId) {
		// A `stale` skip (the song already moved on) leaves nothing on stage to stop the removal.
		const refused = handlePlayerCommand({ cmd: 'skip', entryId: stage.id }, serverHub(app, actor.singerId));
		if (refused === 'not_yours' || refused === 'locked') return { refused };
	}

	const turns = storedOrder(removableOnLeave(app, targetId))
		.filter(isWaiting)
		.map((entry) => ({ entry, before: neighboursOf(app.state.entries, entry.id) }));
	const by = { singerId: actor.singerId! };
	app.outbox.removedYou(targetId, by);
	doLeave(app, targetId);
	const session = app.singers.endSession(targetId);
	app.outbox.releaseSinger(targetId);
	app.publish({ type: 'singer:left', singerId: targetId });
	app.outbox.roomChanged({ key: 'notice.person', by, name: target.displayName, at: new Date(app.now()).toISOString() });

	const ttl = REMOVE_UNDO_MS + UNDO_GRACE_MS;
	removedOf(app).set(targetId, {
		roomId,
		displayName: target.displayName,
		personId: app.singers.byId(targetId)?.personId ?? null,
		session,
		turns,
		until: app.now() + ttl
	});
	return { undo: app.signer.sign(RESTORE_USE, { singerId: targetId, by: actor.singerId }, ttl) };
}

/** Why a restore is refused: `expired` a forged, spent or late token; `not_found` an asker outside the removed person's
 *  room; `forbidden` the `people` control; `duplicate` their name, held again by someone who joined in the window, or
 *  their phone, joined again. */
export type RestoreRefusal = 'expired' | 'not_found' | 'forbidden' | 'duplicate';

/** A singer of this kept person in the room now (here or away). */
function rejoined(app: SingersDeps, roomId: string, personId: string): boolean {
	const { here, away } = roomMembership(app, roomId);
	const ids = new Set(app.singers.byPerson(personId).map((s) => s.id));
	return [...here, ...away].some((s) => ids.has(s.id));
}

/** A join from a phone still carrying the `encore_singer` cookie a removal ended (#5301): that phone is in again, as a
 *  new singer, so the removal's Undo would put a second of it back. Read by the join, which has the cookie. */
export function noteRejoin(app: SingersDeps, sessionCookie: string | undefined): void {
	if (!sessionCookie) return;
	const hashed = hashToken(sessionCookie);
	for (const r of removedOf(app).values()) if (r.session === hashed) r.rejoined = true;
}

/** Undo of a removal inside its window, from inside their room: whoever removed them, or anyone the `people` control
 *  lets in. Their session comes back, so the same phone is in again, and each turn goes back beside its old neighbour.
 *  A refused restore leaves the token for another try in the window. shortcut: a host cleared by the removal stays
 *  cleared, and a skipped song stays skipped. */
export function restorePerson(
	app: EncoreApp,
	actor: Actor,
	token: unknown,
	targetId: string
): 'restored' | RestoreRefusal {
	const removed = removedOf(app);
	// The asker's room as `peopleActor` reads it: their own, or the active room for a host session alone.
	const askerRoom = actor.singerId ? app.singers.byId(actor.singerId)?.roomId : app.activeRoomId;
	let refused: RestoreRefusal = 'expired';
	const data = app.signer.take<{ singerId: string; by: string }>(token, RESTORE_USE, (d) => {
		const r = d.singerId === targetId ? removed.get(d.singerId) : undefined;
		if (!r) return false;
		if (askerRoom !== r.roomId) {
			refused = 'not_found';
			return false;
		}
		if (!(actor.singerId && d.by === actor.singerId) && !roomGate(app, actor.singerId, 'people').ok) {
			refused = 'forbidden';
			return false;
		}
		// The name was free at once (D-24): one rejoined under it, so putting this person back would make two of them.
		// So would a phone that has joined again since, under any name: a kept person's, or a guest's (#5301).
		if (r.rejoined || (r.personId && rejoined(app, r.roomId, r.personId))) {
			refused = 'duplicate';
			return false;
		}
		try {
			assertNameFree(app, r.roomId, r.displayName, d.singerId);
		} catch (e) {
			if (!(e instanceof NameTakenError)) throw e;
			refused = 'duplicate';
			return false;
		}
		return true;
	});
	if (!data) return refused;
	const r = removed.get(data.singerId)!;
	removed.delete(data.singerId);
	if (r.session) app.singers.restoreSession(data.singerId, r.session);
	// In the room again, as away until their phone, closed by the removal, reconnects.
	app.presence.connect(data.singerId, app.now());
	app.presence.disconnect(data.singerId, app.now());
	endLostSeats(app, r.roomId, r.displayName);
	const hub = serverHub(app, actor.singerId);
	for (const { entry, before } of r.turns) {
		// A song deleted from the library since is not booked again.
		if (!app.mediaById.has(entry.mediaId) || app.state.entries.some((e) => e.id === entry.id)) continue;
		app.state.applyQueueOp({ op: 'line.add', entry }, { heldId: null });
		const others = storedOrder(app.state.entries as QueueEntry[])
			.filter((e) => isWaiting(e) && e.id !== entry.id)
			.map((e) => e.id);
		const { entries } = app.state.applyQueueOp(
			{ op: 'line.move', id: entry.id, toIdx: undoIndex(others, before) },
			{ heldId: null }
		);
		hub.onEntryAdded?.(entry.mediaId, entries);
		app.publish(QUEUE_CHANGED);
	}
	app.outbox.refreshMembership();
	return 'restored';
}
