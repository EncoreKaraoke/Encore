// The D-01 `cmd` line RoomOps (D-04, D-11), translated onto hub QueueOps so the socket and the server's own changes
// share one validator and one reducer (hub.ts `handleQueueCommand`). See docs/SERVER.md#the-socket-protocol.

import type { QueueEntry, QueueOp } from '../../contract';
import type { ErrorCode } from '../../contract/errors';
import type { RoomOp } from '../../contract/ops';
import { notYetTarget } from '../../on-deck';
import { storedOrder } from '../../contract/queue/rotation';
import { inLine } from '../../contract/core/types';
import { heldOnDeck, isEntryReady, reseq } from '../rotation';
import { runQueueCommand, type HubDeps, type RoomRead } from './hub';
import { orderingOf } from './queue-refusals';
import { introLater, playSwapped } from './player';
import { inIntro } from './stage-room';
import { turnRight, turnRole } from './duet-op';
import { NOBODY_BEHIND } from './on-deck-ops';

export const LINE_OPS = [
	'line.add',
	'line.move',
	'line.move-mine',
	'line.remove',
	'line.play-next',
	'line.let-others-first',
	'line.swap',
	'turn.prefs',
	'turn.retry',
	'turn.for-room',
	'turn.surprise',
	'duet.invite',
	'duet.ask',
	'duet.open',
	'duet.accept',
	'duet.decline',
	'duet.leave',
	'turn.ready',
	'line.step-out',
	'line.step-in'
] as const satisfies readonly RoomOp['op'][];
export type LineOp = Extract<RoomOp, { op: (typeof LINE_OPS)[number] }>;

export function isLineOp(op: RoomOp): op is LineOp {
	return (LINE_OPS as readonly string[]).includes(op.op);
}

export interface LineCmdFacts {
	now: number;
	/** The key this singer last finished the song in; 0 when none. */
	rememberedKey?: (singerId: string, songId: string) => number;
	/** The guide they last finished it with (D-37); null when none, which leaves the room's default. */
	rememberedGuide?: (singerId: string, songId: string) => number | null;
}

export type Refused = { ok: false; code: ErrorCode; detail?: Record<string, string> };
type Translated = { ok: true; op: QueueOp } | { ok: true; op: null } | Refused;

/** Your turns in the line, in line order: the index space of `line.move-mine`'s `toMineIndex` (later rounds included),
 *  the same turns `reorderWithinSinger` permutes, so a stepped-out turn counts in neither. */
export function mineIds(entries: readonly QueueEntry[], singerId: string | undefined): string[] {
	return storedOrder(entries as QueueEntry[])
		.filter((e) => inLine(e) && e.singerId === singerId)
		.map((e) => e.id);
}

/** 03 D-38: a turn whose song failed, or that is picking another, has no place to move to (G-20: no grip on it). The
 *  phone hides the controls; the server refuses the op too (H-06 §7, #5311). */
const FAILED_TURN: Refused = { ok: false, code: 'bad_request', detail: { reason: 'failed_turn' } };
const failedTurn = (deps: RoomRead, id: string) => {
	const status = deps.state.entries.find((e) => e.id === id)?.status;
	return status === 'picking' || status === 'failed';
};

/** The QueueOp a line RoomOp means, or the code it is refused with before it reaches the hub. Pure (#5428). */
export function toQueueOp(op: LineOp, deps: RoomRead, facts: LineCmdFacts): Translated {
	const actor = deps.actorSingerId;
	switch (op.op) {
		case 'line.add': {
			if (!actor) return { ok: false, code: 'not_joined' };
			// D-37, remembered per song: an add that names no key or guide gets the ones this person last sang it with.
			const keyShift = op.keyShift ?? facts.rememberedKey?.(actor, op.songId);
			const guideLevel = op.guideLevel ?? facts.rememberedGuide?.(actor, op.songId) ?? undefined;
			return {
				ok: true,
				op: {
					op: 'line.add',
					entry: {
						id: op.turnId,
						mediaId: op.songId,
						singerId: actor,
						status: 'queued',
						addedAt: facts.now,
						rotationSeq: 0,
						...(keyShift !== undefined ? { keyShift } : {}),
						...(guideLevel !== undefined ? { guideLevel } : {}),
						// D-07: the hub judges the ask as it judges `duet.invite`, and stamps the invite's expiry.
						...(op.partner
							? { duet: op.partner.kind === 'invite' ? { state: 'invited', to: op.partner.to } : { state: 'open' } }
							: {})
					}
				}
			};
		}
		case 'line.move':
			if (failedTurn(deps, op.turnId)) return FAILED_TURN;
			return { ok: true, op: { op: 'line.move', id: op.turnId, toIdx: op.toIndex } };
		case 'line.move-mine': {
			if (!actor) return { ok: false, code: 'not_joined' };
			const turn = deps.state.entries.find((e) => e.id === op.turnId);
			// The hub judges an unknown turn, one on stage or stepped out (stale) and someone else's (not_yours) before any
			// index is read.
			if (!turn || turn.singerId !== actor || !inLine(turn))
				return { ok: true, op: { op: 'line.move-mine', id: op.turnId, toSeq: 0 } };
			if (turn.status === 'picking') return FAILED_TURN;
			const mine = mineIds(deps.state.entries, actor);
			if (!Number.isInteger(op.toMineIndex) || op.toMineIndex < 0 || op.toMineIndex >= mine.length)
				return { ok: false, code: 'bad_request' };
			// Already there: acked with nothing to apply, no token and no deltas (D-38 edge cases).
			if (mine.indexOf(op.turnId) === op.toMineIndex) return { ok: true, op: null };
			return { ok: true, op: { op: 'line.move-mine', id: op.turnId, toSeq: op.toMineIndex } };
		}
		case 'line.remove':
			return { ok: true, op: { op: 'line.remove', id: op.turnId } };
		case 'line.play-next': {
			// Proposal 14: someone else's On deck turn keeps its spot, so "next" is right behind it (H-07 §6).
			const entries = deps.state.entries as QueueEntry[];
			const held = heldOnDeck(entries, deps.mediaById, orderingOf(deps), deps.listAway?.() ?? []);
			const behind = held && held.id !== op.turnId && held.singerId !== actor;
			if (failedTurn(deps, op.turnId)) return FAILED_TURN;
			// `moveToIndex` indexes the line in stored order after taking the turn out, so one ahead of it lands at `at`.
			const line = storedOrder(entries).filter(inLine);
			const at = behind ? line.findIndex((e) => e.id === held?.id) : -1;
			const from = line.findIndex((e) => e.id === op.turnId);
			// Already next (first, or right behind someone's On deck turn): acked with nothing to apply, so no notice and no
			// Undo for a move that moved nothing (#5311).
			if (from >= 0 && from === at + 1) return { ok: true, op: null };
			const toIdx = at >= 0 ? { toIdx: from >= 0 && from < at ? at : at + 1 } : {};
			return { ok: true, op: { op: 'line.play-next', id: op.turnId, ...toIdx } };
		}
		case 'line.let-others-first': {
			// Where "Not yet" sends it: behind the next someone else's turn that can play.
			// The line as the reducer reads `toIdx` in: a stepped-out turn has no place in it (#4848).
			const waiting = reseq(deps.state.entries as QueueEntry[], orderingOf(deps)).filter(inLine);
			const target = notYetTarget(waiting, op.turnId, (e) => e.status === 'queued' && isEntryReady(e, deps.mediaById));
			// With no target the hub still judges it, so an unknown turn or someone else's reads as such.
			return { ok: true, op: { op: 'line.let-others-first', id: op.turnId, toIdx: target?.toIdx ?? NOBODY_BEHIND } };
		}
		case 'line.swap': {
			const singer = deps.state.entries.find((e) => e.id === op.turnId)?.singerId ?? actor ?? '';
			const keyShift = facts.rememberedKey?.(singer, op.songId) ?? 0;
			// The guide is the singer's own voice (the hub's rule), so only their own swap brings back their guide.
			const guideLevel = singer === actor ? (facts.rememberedGuide?.(singer, op.songId) ?? null) : null;
			const drop = op.dropTurnId ? { dropId: op.dropTurnId } : {};
			return { ok: true, op: { op: 'line.swap', id: op.turnId, mediaId: op.songId, keyShift, guideLevel, ...drop } };
		}
		case 'turn.prefs':
			return {
				ok: true,
				op: { op: 'turn.prefs', id: op.turnId, keyShift: op.keyShift, guideLevel: op.guideLevel }
			};
		case 'turn.retry':
			return { ok: true, op: { op: 'turn.retry', id: op.turnId } };
		case 'turn.for-room':
			return { ok: true, op: { op: 'turn.for-room', id: op.turnId, on: op.on } };
		case 'turn.surprise':
			return { ok: true, op: { op: 'turn.surprise', id: op.turnId, on: op.on } };
		// `expiresAt` and `by` are placeholders here: the hub writes its own clock's and the session's.
		case 'duet.invite':
			return { ok: true, op: { op: 'duet.invite', id: op.turnId, to: op.to, expiresAt: '' } };
		case 'duet.ask':
			return { ok: true, op: { op: 'duet.ask', id: op.turnId, by: actor ?? '', expiresAt: '' } };
		case 'duet.open':
			return { ok: true, op: { op: 'duet.open', id: op.turnId } };
		case 'duet.accept':
			return { ok: true, op: { op: 'duet.accept', id: op.turnId, by: actor ?? '' } };
		case 'duet.decline':
			return { ok: true, op: { op: 'duet.decline', id: op.turnId } };
		case 'duet.leave':
			return { ok: true, op: { op: 'duet.leave', id: op.turnId, by: actor ?? '' } };
		// D-37. Step out and in name no turn: the hub writes the sender's singer and its own clock.
		case 'turn.ready':
			return { ok: true, op: { op: 'turn.ready', id: op.turnId, ready: op.ready } };
		case 'line.step-out':
			return { ok: true, op: { op: 'line.step-out', singerId: actor ?? '', at: 0 } };
		case 'line.step-in':
			return { ok: true, op: { op: 'line.step-in', singerId: actor ?? '' } };
	}
}

/** One line `cmd`: applied through the hub, or refused with its D-01 code. `opId` is the hub's `clientOpId`, so a
 *  resend is re-acked exactly as on the old wire. */
export function runLineCmd(
	opId: string,
	op: LineOp,
	deps: HubDeps,
	facts: LineCmdFacts
): { ok: true; moved?: false; letThrough?: string } | Refused {
	// D-37 "Move us later": Not yet on the turn in its intro, from its singer or joined partner. D-04's Not yet is for a
	// waiting turn; this one is on stage, so it goes through the player.
	if (op.op === 'line.let-others-first' && inIntro(deps, op.turnId)) {
		if (!deps.actorSingerId) return { ok: false, code: 'not_joined' };
		const turn = deps.state.entries.find((e) => e.id === op.turnId)!;
		if (!turnRight('start', turnRole(turn, deps.actorSingerId))) return { ok: false, code: 'not_yours' };
		if (deps.hasOp?.(opId)) return { ok: true };
		const letThrough = introLater(deps, op.turnId);
		if (!letThrough) return { ok: false, code: 'stale' };
		deps.seenOp?.(opId);
		return { ok: true, letThrough };
	}
	const translated = toQueueOp(op, deps, facts);
	if (!translated.ok) return translated;
	if (!translated.op) {
		deps.seenOp?.(opId);
		return { ok: true, moved: false };
	}
	const run = runQueueCommand({ clientOpId: opId, op: translated.op }, deps);
	if ('refused' in run) {
		// Answered to this socket only (D-49's ban card included): nothing else is said or logged.
		const { code, detail } = run.refused;
		return { ok: false, code, ...(detail ? { detail } : {}) };
	}
	// D-11: a failed turn's new song plays at once while its failure still holds the stage.
	if (op.op === 'line.swap') playSwapped(deps, op.turnId);
	return { ok: true };
}
