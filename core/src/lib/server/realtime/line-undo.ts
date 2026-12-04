// Line Undo (D-04, QA-15): the ack of a move, remove or Play next carries an `UndoToken` whose `id` is signed by the
// app's one signer (signed-token.ts) over ids only; `line.undo` applies the inverse against the line as it is now.
// See docs/SERVER.md#line-undo. Relative imports only: server.ts reaches this.

import { isWaiting, type QueueEntry, type QueueOp, type ServerEvent } from '../../contract';
import type { ErrorCode } from '../../contract/errors';
import type { UndoToken } from '../../contract/ops';
import { storedOrder } from '../../contract/queue/rotation';
import type { Signer } from '../signed-token';
import { mediaFor, roomRefusal, type HubDeps } from './hub';

export const LINE_UNDO_USE = 'line-undo';
/** The server's cap; the phone offers Undo only while its 5 s toast is up. */
export const LINE_UNDO_MS = 10 * 60_000;

export type UndoableOp = 'line.move' | 'line.remove' | 'line.play-next';
const KIND = { 'line.move': 'move', 'line.remove': 'remove', 'line.play-next': 'play-next' } as const;
type Kind = (typeof KIND)[UndoableOp];

/** What the signature covers: ids only. */
interface Signed {
	kind: Kind;
	turnId: string;
	before: { prevId: string | null; nextId: string | null };
	epochNowTurnId: string | null;
	by: string;
}

/** The line and the turn on stage just before an op. */
export interface Was {
	entries: readonly QueueEntry[];
	nowTurnId: string | null;
}

const waitingIds = (entries: readonly QueueEntry[]) =>
	storedOrder(entries as QueueEntry[])
		.filter(isWaiting)
		.map((e) => e.id);

/** The turn's neighbours in the waiting line, read before the op. */
export function neighboursOf(entries: readonly QueueEntry[], turnId: string): Signed['before'] {
	const ids = waitingIds(entries);
	const i = ids.indexOf(turnId);
	return { prevId: ids[i - 1] ?? null, nextId: i >= 0 ? (ids[i + 1] ?? null) : null };
}

/** Where the turn goes back, among the waiting turns other than it: after `prevId` if it is still waiting, else before
 *  `nextId`, else the end. */
export function undoIndex(others: readonly string[], before: Signed['before']): number {
	const prev = before.prevId ? others.indexOf(before.prevId) : -1;
	if (prev >= 0) return prev + 1;
	const next = before.nextId ? others.indexOf(before.nextId) : -1;
	return next >= 0 ? next : others.length;
}

// shortcut: the same count as #2413's hub.ts `pickLimitRefusal`, which is not on main yet; call it once #2413 merges.
function overPickLimit(deps: Pick<HubDeps, 'getSettings' | 'state'>, singerId: string): boolean {
	const limit = deps.getSettings?.().room.songsPerGuest;
	if (limit == null) return false;
	return deps.state.entries.filter((e) => e.singerId === singerId && isWaiting(e)).length >= limit;
}

export function createLineUndo(signer: Signer, now: () => number) {
	// A removed turn's row, kept server-side for as long as its token lives, so the token itself carries only ids.
	const removed = new Map<string, { entry: QueueEntry; until: number }>();
	const sweep = () => {
		for (const [id, r] of removed) if (r.until <= now()) removed.delete(id);
	};

	return {
		/** The token for a move/remove/play-next that just applied, from the line and stage `was` before it. None for a
		 *  turn that was not waiting: removing the one on stage is a skip (D-05). */
		tokenFor(op: UndoableOp, turnId: string, was: Was, by: string): UndoToken | undefined {
			sweep();
			const entry = was.entries.find((e) => e.id === turnId);
			if (!entry || !isWaiting(entry)) return undefined;
			const before = neighboursOf(was.entries, turnId);
			const data: Signed = { kind: KIND[op], turnId, before, epochNowTurnId: was.nowTurnId, by };
			if (op === 'line.remove') removed.set(turnId, { entry, until: now() + LINE_UNDO_MS });
			return {
				id: signer.sign(LINE_UNDO_USE, data, LINE_UNDO_MS),
				kind: data.kind,
				turnId,
				before,
				epochNowTurnId: was.nowTurnId,
				expiresAt: new Date(now() + LINE_UNDO_MS).toISOString()
			};
		},

		/** `line.undo`: the inverse against the line as it is now, or why not. A forged, spent or expired token, a new turn
		 *  on stage, and a turn that played, was removed or left all read `undo_expired`. */
		undo(token: UndoToken, opId: string, deps: HubDeps): { ok: true } | { ok: false; code: ErrorCode } {
			sweep();
			const actor = deps.actorSingerId;
			if (!actor) return { ok: false, code: 'not_joined' };
			let refused: ErrorCode = 'undo_expired';
			const data = signer.take<Signed>(token.id, LINE_UNDO_USE, (d) => {
				if (d.epochNowTurnId !== deps.state.playback.currentEntryId) return false;
				const here = deps.state.entries.find((e) => e.id === d.turnId);
				if (d.kind === 'remove' ? here || !removed.has(d.turnId) : !here || !isWaiting(here)) return false;
				// The one who made the change, or anyone who may change the room's line.
				if (d.by !== actor && roomRefusal(deps, 'line')) {
					refused = roomRefusal(deps, 'line') === 'join the room first' ? 'not_joined' : 'locked';
					return false;
				}
				if (d.kind !== 'remove') return true;
				// A turn back is a turn again: its song must still be in the library, and it counts for songs per guest.
				const back = removed.get(d.turnId)!.entry;
				if (!deps.mediaById.has(back.mediaId) || deps.isDeleting?.(back.mediaId)) return false;
				if (overPickLimit(deps, back.singerId)) {
					refused = 'pick_limit';
					return false;
				}
				return true;
			});
			if (!data) return { ok: false, code: refused };

			const back = data.kind === 'remove' ? removed.get(data.turnId)!.entry : null;
			removed.delete(data.turnId);
			const added = back ? deps.state.applyQueueOp({ op: 'line.add', entry: back }, { heldId: null }) : null;
			const others = waitingIds(deps.state.entries).filter((id) => id !== data.turnId);
			const move: QueueOp = { op: 'line.move', id: data.turnId, toIdx: undoIndex(others, data.before) };
			const { rev, canonicalOps, entries } = deps.state.applyQueueOp(move, { heldId: null });
			deps.seenOp?.(opId);
			// The remove gave up the song's claim on the worker (hub.ts `onEntryRemoved`); the turn takes it back.
			if (back) deps.onEntryAdded?.(back.mediaId, entries);
			const ops = [...(added?.canonicalOps ?? []), ...canonicalOps];
			const patch: Extract<ServerEvent, { type: 'queue:patch' }> = {
				type: 'queue:patch',
				patch: { rev, ops, causedBy: opId, entries, media: mediaFor(entries, deps) }
			};
			deps.publish(patch);
			return { ok: true };
		}
	};
}
