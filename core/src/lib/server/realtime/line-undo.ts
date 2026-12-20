// Line Undo (D-04, QA-15): the ack of a move, remove or Play next carries an `UndoToken` whose `id` is signed by the
// app's one signer (signed-token.ts) over ids only; `line.undo` applies the inverse against the line as it is now.
// See docs/SERVER.md#line-undo. Relative imports only: server.ts reaches this.

import { inLine, isWaiting, type QueueEntry, type QueueOp } from '../../contract';
import type { ErrorCode } from '../../contract/errors';
import { controlNeeded } from '../../contract/controls';
import type { UndoToken } from '../../contract/ops';
import { storedOrder } from '../../contract/queue/rotation';
import type { Signer } from '../signed-token';
import { QUEUE_CHANGED, type HubDeps, type RoomRead } from './hub';
import { pickLimitRefusal, roomRefusal, turnRefusal } from './queue-refusals';
import type { Refusal } from './refusal';
import { introBack } from './player';
import { inIntro } from './stage-room';

export const LINE_UNDO_USE = 'line-undo';
/** The server's cap; the phone offers Undo only while its 5 s toast is up. */
export const LINE_UNDO_MS = 10 * 60_000;

export type UndoableOp =
	| 'line.move'
	| 'line.remove'
	| 'line.play-next'
	| 'line.move-mine'
	| 'line.swap'
	| 'line.step-out'
	| 'line.let-others-first';
const KIND = {
	'line.move': 'move',
	// #5131 (G-22 / G-23 Wait a turn): a waiting turn moved back one; the inverse moves it to where it was.
	'line.let-others-first': 'move',
	'line.remove': 'remove',
	'line.play-next': 'play-next',
	'line.move-mine': 'move-mine',
	'line.swap': 'swap',
	// D-37: one token for every turn the singer took out; `turnId` names the first, and the inverse is a step-in.
	'line.step-out': 'step-out'
} as const;
type Kind = (typeof KIND)[UndoableOp];
/** The kinds only the one who made the change may undo (D-38): your picks, and your turn's song. */
const OWN_KINDS: readonly Kind[] = ['move-mine', 'swap'];

/** The line ops whose ack carries their own Undo (D-04, D-38). */
const UNDOABLE: ReadonlySet<string> = new Set<UndoableOp>([
	'line.move',
	'line.remove',
	'line.play-next',
	'line.move-mine',
	'line.swap',
	// #5131: Wait a turn on a waiting turn. In its intro it is Move us later, whose token is `introLaterToken`.
	'line.let-others-first'
]);

/** Which Undo a line op's ack carries: the op's own; a step-out's one token, keyed on the first turn it took out
 *  (D-37); or Move us later's, while the turn let through is in its intro. Null: none. */
export type UndoPlan =
	| { kind: 'op'; op: UndoableOp; turnId: string }
	| { kind: 'step-out'; turnId: string }
	| { kind: 'intro-later'; turnId: string; letThrough: string };
export function undoPlanOf(
	op: { op: string; turnId?: string },
	result: { moved?: false; letThrough?: string },
	was: readonly QueueEntry[],
	by: string | undefined
): UndoPlan | null {
	if (op.turnId && UNDOABLE.has(op.op) && result.moved !== false && !result.letThrough)
		return { kind: 'op', op: op.op as UndoableOp, turnId: op.turnId };
	const firstOut = op.op === 'line.step-out' ? was.find((e) => e.singerId === by && inLine(e)) : undefined;
	if (firstOut) return { kind: 'step-out', turnId: firstOut.id };
	if (result.letThrough && op.turnId) return { kind: 'intro-later', turnId: op.turnId, letThrough: result.letThrough };
	return null;
}

/** What the signature covers: ids only. */
export interface Signed {
	kind: Kind;
	turnId: string;
	before: { prevId: string | null; nextId: string | null };
	epochNowTurnId: string | null;
	/** The store's `stageTurns` at mint: a token holds only while the stage hasn't changed hands since, idle included. */
	stage: number;
	by: string;
	/** kind 'swap': the song the turn had with its key and guide. */
	prevSongId?: string;
	prevKeyShift?: number;
	prevGuideLevel?: number | null;
	/** kind 'move' from Move us later (D-37): `turnId` left its intro for `epochNowTurnId`'s; the inverse swaps back. */
	intro?: true;
	/** A Wait a turn on a turn not deferred before: its Undo clears `deferred` (#5331). */
	undefer?: true;
	/** kind 'move' from Wait a turn (#5341): every pick of the singer's it moved, `turnId` first, in line order. */
	moved?: string[];
}

/** Wait a turn's block (`letThroughTo`): `turnId` and the singer's picks that went with it behind the turn let
 *  through, read off the line before (`was`) and after the move; and the block's neighbours before it. */
function waitBlock(was: readonly QueueEntry[], after: readonly QueueEntry[], turnId: string, singerId: string) {
	const wasIds = waitingIds(was);
	const nowIds = waitingIds(after);
	const at = nowIds.indexOf(turnId);
	// The turn let through is just ahead of the block now; the block is the singer's picks that were ahead of it.
	const through = wasIds.indexOf(nowIds[at - 1] ?? '');
	const moved: string[] = [];
	for (const id of nowIds.slice(at)) {
		if (after.find((e) => e.id === id)?.singerId !== singerId || wasIds.indexOf(id) > through) break;
		moved.push(id);
	}
	if (!moved.length) return null;
	const i = wasIds.indexOf(turnId);
	const before = { prevId: wasIds[i - 1] ?? null, nextId: wasIds.slice(i).find((id) => !moved.includes(id)) ?? null };
	return { moved, before };
}

/** The line and the turn on stage just before an op. */
export interface Was {
	entries: readonly QueueEntry[];
	nowTurnId: string | null;
	/** The store's `stageTurns` then. */
	stage: number;
}

const waitingIds = (entries: readonly QueueEntry[]) =>
	storedOrder(entries as QueueEntry[])
		.filter(inLine)
		.map((e) => e.id);

/** Your turns in the line, in line order: `line.move-mine`'s index space. */
const mineOf = (entries: readonly QueueEntry[], singerId: string) =>
	storedOrder(entries as QueueEntry[])
		.filter((e) => inLine(e) && e.singerId === singerId)
		.map((e) => e.id);

/** The turn's neighbours in the waiting line, or among `ids` when given (your turns, for 'move-mine'), read before
 *  the op. */
export function neighboursOf(
	entries: readonly QueueEntry[],
	turnId: string,
	ids: readonly string[] = waitingIds(entries)
): Signed['before'] {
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

/** The ops that take a change back against the line as it is now, in order. */
function inverseOf(data: Signed, actor: string, deps: HubDeps): QueueOp[] {
	const entries = deps.state.entries;
	if (data.moved) {
		// #5341: Wait a turn's block goes back together, in its order: each to the end, then each into its place.
		const moved = data.moved.filter((id) => waitingIds(entries).includes(id));
		const others = waitingIds(entries).filter((id) => !moved.includes(id));
		const at = undoIndex(others, data.before);
		const toEnd = moved.map((id): QueueOp => ({ op: 'line.move', id, toIdx: Number.MAX_SAFE_INTEGER }));
		return [...toEnd, ...moved.map((id, k): QueueOp => ({ op: 'line.move', id, toIdx: at + k }))];
	}
	return [inverseOne(data, actor, entries)];
}

function inverseOne(data: Signed, actor: string, entries: readonly QueueEntry[]): QueueOp {
	if (data.kind === 'swap')
		// The song back with the key and guide it had, so the turn is as it was (D-38, the inverse `line.swap`).
		return {
			op: 'line.swap',
			id: data.turnId,
			mediaId: data.prevSongId!,
			keyShift: data.prevKeyShift ?? 0,
			guideLevel: data.prevGuideLevel ?? null
		};
	if (data.kind === 'move-mine') {
		const others = mineOf(entries, actor).filter((id) => id !== data.turnId);
		return { op: 'line.move-mine', id: data.turnId, toSeq: undoIndex(others, data.before) };
	}
	const others = waitingIds(entries).filter((id) => id !== data.turnId);
	return { op: 'line.move', id: data.turnId, toIdx: undoIndex(others, data.before) };
}

/** #4849: a removed turn comes back out of the line only while its singer is out now. Their other waiting turns say
 *  so; with none, it is the one record of their step-out and keeps it, so their Step in still finds it. */
function comeBack(e: QueueEntry, deps: HubDeps): QueueEntry {
	const others = deps.state.entries.filter((o) => o.singerId === e.singerId && o.id !== e.id && isWaiting(o));
	return { ...e, outAt: others.length ? (others.find((o) => o.outAt)?.outAt ?? null) : (e.outAt ?? null) };
}

/** Whether a token's undo may run against the room as it is now (#5428): refused with its code, or applied once the
 *  song a turn back needs is filed again. `back` is the removed turn's kept row, if any. Pure: the shell files the
 *  song, consumes the token and applies the inverse. */
export type UndoDecision =
	{ kind: 'refused'; code: ErrorCode } | { kind: 'apply'; prepare?: { mediaId: string; singerId: string } };
const EXPIRED: UndoDecision = { kind: 'refused', code: 'undo_expired' };
const APPLY: UndoDecision = { kind: 'apply' };
export function decideUndo(d: Signed, room: RoomRead, actor: string, back: QueueEntry | undefined): UndoDecision {
	if (d.stage !== room.state.stageTurns) return EXPIRED;
	const here = room.state.entries.find((e) => e.id === d.turnId);
	const ok = (yes: boolean) => (yes ? APPLY : EXPIRED);
	// Move us later is undone while the turn let through is still in its intro, by the moved turn's own people.
	if (d.intro) return ok(d.by === actor && inIntro(room, d.epochNowTurnId) && !!here && isWaiting(here));
	// A step-out is undone while that turn is still out: stepping in by hand already did what Undo would.
	if (d.kind === 'step-out') return ok(d.by === actor && !!here && isWaiting(here) && !!here.outAt);
	if (d.kind === 'remove' ? here || !back : !here || !isWaiting(here)) return EXPIRED;
	if (OWN_KINDS.includes(d.kind)) {
		// Your picks and your turn's song (D-38): only the one who made the change, while the turn is still theirs.
		if (d.by !== actor || here!.singerId !== actor) return { kind: 'refused', code: 'not_yours' };
		if (d.kind !== 'swap') return APPLY;
		// A song that left the library can't go back in, nor a banned one (D-49), as a swap to it is refused
		// (#4602). A failed turn's swap signs no token (`tokenFor`).
		const song = d.prevSongId!;
		if (!room.mediaById.has(song) || room.isDeleting?.(song) || room.bannedShame?.(song)) return EXPIRED;
		return { kind: 'apply', prepare: { mediaId: song, singerId: actor } };
	}
	// The one who made the change, or anyone who may change the room's line.
	const control = controlNeeded('line.undo', { mine: d.by === actor });
	const lineRefusal = control ? roomRefusal(room, control) : null;
	if (lineRefusal) return { kind: 'refused', code: lineRefusal.code };
	if (d.kind !== 'remove') return APPLY;
	// A turn back is a turn again: its song must still be in the library and not banned, its singer still in the
	// room, and it counts for songs per guest (#4602).
	if (!room.mediaById.has(back!.mediaId) || room.isDeleting?.(back!.mediaId)) return EXPIRED;
	if (room.bannedShame?.(back!.mediaId) || room.inRoom?.(back!.singerId) === false) return EXPIRED;
	if (pickLimitRefusal(room, back!)) return { kind: 'refused', code: 'pick_limit' };
	return { kind: 'apply', prepare: { mediaId: back!.mediaId, singerId: back!.singerId } };
}

export function createLineUndo(signer: Signer, now: () => number, onRollback: (undo: () => void) => void = () => {}) {
	// A removed turn's row, kept server-side for as long as its token lives, so the token itself carries only ids.
	const removed = new Map<string, { entry: QueueEntry; until: number }>();
	const sweep = () => {
		for (const [id, r] of removed) if (r.until <= now()) removed.delete(id);
	};

	return {
		/** The token `undoPlanOf` names, for a line op that just applied: `was` before it, `after` the line now. */
		tokenOfPlan(plan: UndoPlan, was: Was, by: string, after: readonly QueueEntry[], stage: number) {
			if (plan.kind === 'op') return this.tokenFor(plan.op, plan.turnId, was, by, after);
			if (plan.kind === 'step-out') return this.tokenFor('line.step-out', plan.turnId, was, by);
			return this.introLaterToken(plan.turnId, plan.letThrough, stage, by);
		},

		/** The token for a line op that just applied, from the line and stage `was` before it. None for a turn that was
		 *  not waiting (removing the one on stage is a skip, D-05), and none for a swap of someone else's turn: only your
		 *  own song change is yours to take back (D-38). */
		tokenFor(
			op: UndoableOp,
			turnId: string,
			was: Was,
			by: string,
			after?: readonly QueueEntry[]
		): UndoToken | undefined {
			sweep();
			const entry = was.entries.find((e) => e.id === turnId);
			if (!entry || !isWaiting(entry)) return undefined;
			if (op === 'line.swap' && entry.singerId !== by) return undefined;
			// G-25 §6 (#5139): a failed turn's swap has no Undo: its song failed tonight (D-11 `cant`), so it can't go back.
			if (op === 'line.swap' && entry.status === 'picking') return undefined;
			const block =
				op === 'line.let-others-first' && after ? waitBlock(was.entries, after, turnId, entry.singerId) : null;
			const before = block
				? block.before
				: op === 'line.move-mine'
					? neighboursOf(was.entries, turnId, mineOf(was.entries, entry.singerId))
					: neighboursOf(was.entries, turnId);
			const data: Signed = {
				kind: KIND[op],
				turnId,
				before,
				epochNowTurnId: was.nowTurnId,
				stage: was.stage,
				by,
				...(block && block.moved.length > 1 ? { moved: block.moved } : {}),
				...(op === 'line.swap'
					? {
							prevSongId: entry.mediaId,
							prevKeyShift: entry.keyShift ?? 0,
							prevGuideLevel: entry.guideLevel ?? null
						}
					: {}),
				...(op === 'line.let-others-first' && !entry.deferred ? { undefer: true as const } : {})
			};
			if (op === 'line.remove') {
				// A remove that throws keeps no row for a token that never went out (#5740).
				const had = removed.get(turnId);
				removed.set(turnId, { entry, until: now() + LINE_UNDO_MS });
				onRollback(() => (had ? removed.set(turnId, had) : removed.delete(turnId)));
			}
			return {
				id: signer.sign(LINE_UNDO_USE, data, LINE_UNDO_MS),
				kind: data.kind,
				turnId,
				before,
				...(data.prevSongId ? { prevSongId: data.prevSongId } : {}),
				epochNowTurnId: was.nowTurnId,
				expiresAt: new Date(now() + LINE_UNDO_MS).toISOString()
			};
		},

		/** D-37: Move us later's token (kind 'move'), minted AFTER the move: it names the turn let through, now in its
		 *  intro, as the stage it is valid for, so a later change of stage expires it like any line Undo. */
		introLaterToken(movedId: string, letThroughId: string, stage: number, by: string): UndoToken {
			const before = { prevId: null, nextId: null };
			const data: Signed = {
				kind: 'move',
				turnId: movedId,
				before,
				epochNowTurnId: letThroughId,
				stage,
				by,
				intro: true
			};
			return {
				id: signer.sign(LINE_UNDO_USE, data, LINE_UNDO_MS),
				kind: 'move',
				turnId: movedId,
				before,
				epochNowTurnId: letThroughId,
				expiresAt: new Date(now() + LINE_UNDO_MS).toISOString()
			};
		},

		/** `line.undo`: the inverse against the line as it is now, or why not. A forged, spent or expired token, a new turn
		 *  on stage, and a turn that played, was removed or left all read `undo_expired`. */
		undo(
			token: UndoToken,
			opId: string,
			deps: HubDeps
		): { ok: true } | { ok: false; code: ErrorCode; reason?: string; detail?: Record<string, string> } {
			sweep();
			const actor = deps.actorSingerId;
			if (!actor) return { ok: false, code: 'not_joined' };
			let refused: ErrorCode = 'undo_expired';
			let unbooked: Refusal | null = null;
			// The remove or swap cancelled the song's job when no other turn named it (hub.ts `onEntryRemoved`), so the turn
			// back files it again, last, as an add does (#4706). Past the singer's cap that is refused as an add is, its
			// reason with it (#4743), rather than putting back a turn whose song nobody makes (#1341).
			const filed = (mediaId: string, singerId: string) => {
				const r = deps.prepareAdd?.(mediaId, singerId);
				if (!r) return true;
				unbooked = turnRefusal(r);
				return false;
			};
			// A command that throws gives the token back, so the Undo can be tapped again (#5740).
			const data = signer.take<Signed>(
				token.id,
				LINE_UNDO_USE,
				(d) => {
					const decided = decideUndo(d, deps, actor, removed.get(d.turnId)?.entry);
					if (decided.kind === 'refused') {
						refused = decided.code;
						return false;
					}
					return !decided.prepare || filed(decided.prepare.mediaId, decided.prepare.singerId);
				},
				(undo) => deps.state.onRollback(undo)
			);
			if (!data) {
				const r = unbooked as Refusal | null;
				return r ? { ok: false, ...r } : { ok: false, code: refused };
			}
			if (data.intro) {
				deps.seenOp?.(opId);
				return introBack(deps, data.turnId, data.epochNowTurnId!) ? { ok: true } : { ok: false, code: 'undo_expired' };
			}
			if (data.kind === 'step-out') {
				deps.state.applyQueueOp({ op: 'line.step-in', singerId: data.by }, { heldId: null });
				deps.seenOp?.(opId);
				deps.publish(QUEUE_CHANGED);
				return { ok: true };
			}

			const kept = removed.get(data.turnId);
			const back = data.kind === 'remove' ? comeBack(kept!.entry, deps) : null;
			removed.delete(data.turnId);
			if (kept) deps.state.onRollback(() => removed.set(data.turnId, kept));
			const swappedTo = data.kind === 'swap' ? deps.state.entries.find((e) => e.id === data.turnId)!.mediaId : null;
			if (back) {
				deps.state.applyQueueOp({ op: 'line.add', entry: back }, { heldId: null });
				// A partner who left in the window: the turn goes as leave.ts's `duetsOnLeave` would have left it.
				const p = back.duet?.state === 'joined' ? back.partnerId : back.duet?.state === 'invited' ? back.duet.to : null;
				if (p && deps.inRoom?.(p) === false)
					deps.state.applyQueueOp(
						back.duet?.state === 'joined'
							? { op: 'duet.leave', id: back.id, by: p }
							: { op: 'duet.expire', id: back.id },
						{ heldId: null }
					);
			}
			let entries = deps.state.entries;
			for (const op of inverseOf(data, actor, deps)) ({ entries } = deps.state.applyQueueOp(op, { heldId: null }));
			if (data.undefer) deps.state.clearDeferred(data.turnId);
			deps.seenOp?.(opId);
			const songBack = back ? back.mediaId : data.kind === 'swap' ? data.prevSongId! : null;
			if (swappedTo) deps.onEntryRemoved?.(swappedTo, entries);
			if (songBack) deps.onEntryAdded?.(songBack, entries);
			deps.publish(QUEUE_CHANGED);
			return { ok: true };
		}
	};
}
