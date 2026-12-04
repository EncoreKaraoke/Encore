// Leaving the room, on purpose: un-queues the leaver's songs (the same carve-out as tapping remove, not the grace timer's decision), forgets them immediately so their name returns to the pool, and the caller clears the session cookie so the phone lands back on /join rather than rehydrating as the same singer. Deliberately does NOT stop the music: a playing entry is left alone (yanking it out from under a watching room is worse than letting it finish; anyone can skip), and an in-flight process runs to completion, since its output is a durable, reusable library asset.

import { serverHub, type EncoreApp } from '../app';
import type { QueueEntry, QueueOp, ServerEvent } from '../../contract';
import { isTerminal } from '../../contract';
import { emitNowPlaying, endStage } from '../realtime/player';
import type { StoredSinger } from './repository';

export interface LeaveResult {
	/** Entry ids removed from the queue. */
	removed: string[];
	/** The still-playing entry of theirs, if any — left alone on purpose. */
	keptPlaying: string | null;
}

/** Everything of theirs a leave would remove. Exposed so the phone can name the cost before asking. */
export function removableOnLeave(app: EncoreApp, singerId: string): QueueEntry[] {
	return app.state.entries.filter((e) => e.singerId === singerId && e.status !== 'playing' && !isTerminal(e));
}

/** Someone else's turns the leaver was part of (D-07): as joined partner (the turn goes solo, `notice.duetSolo` to the
 *  room) or as invitee (the inviter hears the same "said not this time" as a decline, so nobody learns who left). */
export function duetsOnLeave(entries: readonly QueueEntry[], singerId: string): DuetOnLeave[] {
	return entries.flatMap((e): DuetOnLeave[] => {
		if (e.singerId === singerId || isTerminal(e)) return [];
		if (e.duet?.state === 'joined' && e.partnerId === singerId)
			return [{ op: { op: 'duet.leave', id: e.id, by: singerId }, entry: e, notice: 'solo' }];
		if (e.duet?.state === 'invited' && e.duet.to === singerId)
			return [{ op: { op: 'duet.expire', id: e.id }, entry: e, notice: 'declined' }];
		return [];
	});
}

type DuetOnLeave = { op: QueueOp; entry: QueueEntry; notice: 'solo' | 'declined' };

export function doLeave(app: EncoreApp, singerId: string): LeaveResult {
	const doomed = removableOnLeave(app, singerId);
	const playing = app.state.entries.find((e) => e.singerId === singerId && e.status === 'playing');

	// Before their own turns go: a duet they were in stays someone else's turn, solo now.
	for (const { op, entry, notice } of duetsOnLeave(app.state.entries, singerId)) {
		const { rev, canonicalOps, entries } = app.state.applyQueueOp(op);
		app.publish({ type: 'queue:patch', patch: { rev, ops: canonicalOps, entries } } satisfies ServerEvent);
		const at = new Date(app.now()).toISOString();
		if (notice === 'solo')
			app.roomChanged?.({ key: 'notice.duetSolo', by: { singerId: entry.singerId }, turnId: entry.id, at });
		else
			app.toSinger?.(entry.singerId, {
				t: 'event',
				e: { kind: 'notice', notice: { key: 'notice.duetDeclined', by: { singerId }, turnId: entry.id, at } }
			});
	}

	// One op per entry through the authoritative path, so every client converges the same way it would on a hand-tapped remove, rather than needing a bespoke bulk-event branch.
	for (const entry of doomed) {
		const { rev, canonicalOps, entries } = app.state.applyQueueOp({ op: 'line.remove', id: entry.id });
		app.publish({ type: 'queue:patch', patch: { rev, ops: canonicalOps, entries } } satisfies ServerEvent);
	}

	// Forget them, then tell server.ts to re-derive. BOTH are needed, and `forget` alone is what this comment used to claim was enough: it deletes the presence record, but the roster in the per-socket replies server.ts builds — the hello reply's queue:sync, via its per-frame `listOnline`/`listAway` — comes from server.ts's CACHED membership snapshot, and that cache is refreshed only on socket edges, on a queue:command and on the 20s sweep. (Not every queue:sync reads it: app.ts's onMediaReady broadcast builds its own from `app.presence.online()`, the live map, with `away` omitted — so that one is never the stale path.) The leaver's own socket closing cannot refresh it either, since `presence.disconnect` is a no-op for a record that is already gone. So without this call the next hello reply — a TV reload, or its 15s heartbeat — re-advertises someone who went home, and the television names them as in the room until the sweep corrects it. The refresh also publishes the `singer:presence` edge both clients already handle, so no new event is needed.
	// The call is optional because server.ts assigns it and the unit harnesses do not; see EncoreApp.refreshMembership.
	app.presence.forget(singerId);
	app.refreshMembership?.();
	// Hosting ends with the host leaving or being removed (D-02), its locks with it, and the room hears it is open.
	const host = app.rooms.host(app.activeRoomId);
	if (host?.by.singerId === singerId) {
		app.rooms.releaseHost(app.activeRoomId);
		app.roomChanged?.({ key: 'notice.release', by: host.by, at: new Date(app.now()).toISOString() });
	}
	// An invite to or from someone who left is void (D-02).
	app.rooms.endInvites(app.activeRoomId, 'expired', singerId);
	// One side effect worth naming, since it is the only way this is observable beyond the roster: refreshing re-runs `presence.evaluate`, which starts the grace clock for ANY singer sitting socket-less with nothing queued — up to 20s earlier than the sweep would have. That is the documented intent (the clock starts on an empty queue, not on the socket drop) and is what the queue:command arm already does. It is NOT affected by where this sits relative to the removals above: those remove only the leaver's own entries, and the leaver is forgotten by the time `evaluate` runs, so no remaining singer's pending set can differ either side of them.

	// Leaving un-queues songs that can change who plays next (the departed singer's queued pick may have been the advertised upNext). Each remove above published only queue:patch, so nowplaying:changed was never re-derived — re-broadcast the true next once, after the removals, only when something was actually removed. Deps mirror the authoritative reconcileOnReady bag in app.ts so upNextAfter ranks by the room's real ordering.
	if (doomed.length > 0) {
		emitNowPlaying({
			state: app.state,
			publish: (e) => app.publish(e),
			mediaById: app.mediaById,
			listSingers: () => app.singers.listPublic(app.activeRoomId),
			getSettings: () => app.settings.getEffective(app.activeRoomId),
			onNowPlaying: (e) => app.plays.onNowPlaying(e)
		});
	}

	return { removed: doomed.map((e) => e.id), keptPlaying: playing?.id ?? null };
}

/** D-35: the night this singer joined was closed by End the night (D-23), so Leave answers `410 room_ended`. */
export function nightEndedFor(app: EncoreApp, me: StoredSinger): boolean {
	const closed = app.nights.closedAt(me.roomId);
	return closed !== null && me.joinedAt < closed;
}

/** D-35 Leave (`POST /api/room/leave`): unlike a Remove, the leaver's own song on stage ends first, as End song does
 *  (D-05), so the TV never holds a singer who has gone. Then doLeave, and the session ends on the SERVER: the token
 *  stops resolving and every socket opened with it is closed. The device cookie is not touched (Join again). */
export function leaveRoom(app: EncoreApp, me: StoredSinger): void {
	const onStage = app.state.entries.find((e) => e.id === app.state.playback.currentEntryId);
	if (onStage?.singerId === me.id) endStage(serverHub(app));
	doLeave(app, me.id);
	app.singers.endSession(me.id);
	app.releaseSinger?.(me.id);
	// Announced apart from the queue patches: a phone with no songs removed gets no patch to infer it from.
	app.publish({ type: 'singer:left', singerId: me.id });
}
