// D-05: the playback ops as room capabilities. Each runs through `handlePlayerCommand`, whose refusals (the turn moved
// on, the singer's own song, the host's lock) become the op's reject code. A skip of someone else's song mints D-38's
// `skip` Undo (R3-01). See docs/SERVER.md#playback-ops. Relative imports only: server.ts reaches this.

import type { PlayerCommand, QueueEntry } from '../../contract';
import type { ErrorCode } from '../../contract/errors';
import type { NoticeWireKey } from '../../contract/notices';
import type { PlaybackOp, UndoToken } from '../../contract/ops';
import type { Signer } from '../signed-token';
import { roomRefusal, type HubDeps } from './hub';
import { turnRight, turnRole } from './duet-op';
import { awaitsStart, handlePlayerCommand, inIntro, skippedAs, unskip, type SkippedAs } from './player';

export const SKIP_UNDO_USE = 'skip-undo';
/** The server's cap (D-38); the phone offers Undo while its 5 s toast is up. */
export const SKIP_UNDO_MS = 10 * 60_000;

export type PlaybackResult =
	| { ok: true; notice?: { key: NoticeWireKey; turnId: string }; undo?: UndoToken }
	| { ok: false; code: ErrorCode; detail?: Record<string, string> };

const NOTICE: Partial<Record<PlaybackOp['op'], NoticeWireKey>> = {
	'play.pause': 'notice.pause',
	'play.resume': 'notice.play',
	'play.restart': 'notice.restart',
	'play.skip': 'notice.skip'
};

/** The old engine's command for an op on the turn `now`. */
function commandOf(op: PlaybackOp, now: string): PlayerCommand {
	switch (op.op) {
		case 'play.pause':
			return { cmd: 'pause' };
		case 'play.resume':
			return { cmd: 'play' };
		case 'play.restart':
			return { cmd: 'restart', entryId: now };
		case 'play.skip':
		case 'play.end-mine':
			return { cmd: 'skip', entryId: op.turnId };
		case 'play.seek':
			return { cmd: 'seek', entryId: op.turnId, positionSec: op.toSec };
		case 'play.key':
			return { cmd: 'key', entryId: op.turnId, semitones: op.keyShift };
		case 'play.guide':
			return { cmd: 'guide', entryId: op.turnId, level: op.level };
	}
}

/** The song's playhead at `at`: the last position, plus the time since a TV reported it while playing. */
function playheadNow(deps: HubDeps, at: number): number {
	const { positionSec, isPlaying } = deps.state.playback;
	const since = deps.state.positionAt;
	return isPlaying && since != null ? positionSec + Math.max(0, at - since) / 1000 : positionSec;
}

const isMine = (turn: QueueEntry | undefined, actor: string) => !!turn && turnRole(turn, actor) !== null;

/** Does the sender send `op` as the turn's own? Its singer, always. A joined partner only for D-37's Start and the
 *  turn's one guide level, which either singer sets (DL-OWN-11, #5337): the key, End song and the transport stay the singer's, so the partner is the room. */
function sendsAsOwner(op: PlaybackOp, turn: QueueEntry | undefined, actor: string, deps: HubDeps): boolean {
	const role = turn ? turnRole(turn, actor) : null;
	if (role !== 'partner') return role === 'singer';
	if (op.op === 'play.guide') return turnRight('guide', role);
	return op.op === 'play.resume' && awaitsStart(deps, turn!.id) && turnRight('start', role);
}

export function createPlayback(signer: Signer, now: () => number) {
	// One per room (D-38): the skip the Undo can take back, and the turn that started after it.
	// `stage`: the store's `stageTurns` just after the skip, so an idle stage after a whole turn reads changed (#3886).
	let lastSkip: {
		undoId: string;
		skipped: QueueEntry;
		successorId: string | null;
		/** How the skipped song was when it was skipped. */
		was: SkippedAs;
		stage: number;
		until: number;
	} | null = null;

	return {
		/** One playback op from `deps.actorSingerId`, applied or refused. */
		run(op: PlaybackOp, deps: HubDeps): PlaybackResult {
			const actor = deps.actorSingerId;
			if (!actor) return { ok: false, code: 'not_joined' };
			// D-39: nothing plays before the party starts; every playback op waits (ruling R24: retryable `starting`).
			if (deps.partyStarted?.() === false) return { ok: false, code: 'starting', detail: { reason: 'not-started' } };
			const stage = deps.state.playback.currentEntryId;
			const turn = deps.state.entries.find((e) => e.id === stage);
			if ('turnId' in op && op.turnId !== stage) return { ok: false, code: 'stale' };
			// End song is the singer's alone, never a duet partner's (DL-OWN-11); the old engine checks key and guide the same way.
			if (op.op === 'play.end-mine' && !turnRight('end', turn ? turnRole(turn, actor) : null))
				return { ok: false, code: 'not_yours' };
			const owner = sendsAsOwner(op, turn, actor, deps);
			if (op.op === 'play.resume') {
				// D-37: a resume of a song already playing resumes nothing, so the second of two Starts (both singers of a
				// duet, or two phones) reads stale. Only for a caller who may send it: a locked one still hears `locked`.
				const may = turn && (owner || !roomRefusal(deps, 'playback'));
				if (may && deps.state.playback.isPlaying) return { ok: false, code: 'stale' };
			}
			if (op.op === 'play.pause') {
				// Nor does a pause of a song already paused: no second notice, and "Paused by" keeps who paused it. A song in
				// its intro or a failure hold is not playing either, and a pause there still does something.
				const p = deps.state.playback;
				const may = turn && (owner || !roomRefusal(deps, 'playback'));
				if (may && !p.isPlaying && !p.heldUntilMs && !inIntro(deps, stage)) return { ok: false, code: 'stale' };
			}
			// The old engine reads a joined partner as someone else, which they are, but for Start and their guide (D-07).
			const asOwner = turn && owner ? { ...deps, actorSingerId: turn.singerId, senderSingerId: actor } : deps;
			// D-37 Start: `play.resume` on a song in its intro. The singer's own moment, so no notice goes with it.
			const start = op.op === 'play.resume' && inIntro(deps, stage);
			// How the song is now, read before the skip moves the stage on: its Undo puts it back so (#4638, #4677).
			const at = now();
			const was = skippedAs(deps, playheadNow(deps, at));
			const refused = handlePlayerCommand(commandOf(op, stage ?? ''), asOwner);
			if (refused) return { ok: false, code: refused };
			// #5494: a Play on an idle stage that found no song to start is no ack, or the phone's tap reads as dead.
			if (!stage && !deps.state.playback.currentEntryId) return { ok: false, code: 'stale' };
			// #4641, #4698: a resume or restart that left the song in its intro played nothing, so the room hears no notice.
			const backInIntro = (op.op === 'play.resume' || op.op === 'play.restart') && inIntro(deps, stage);
			if (start || backInIntro) return { ok: true };
			const key = NOTICE[op.op];
			const notice = key && stage ? { key, turnId: stage } : undefined;
			if (op.op !== 'play.skip' || !turn || isMine(turn, actor)) return { ok: true, ...(notice ? { notice } : {}) };
			// Your own turn started next: that isn't undone, so no token (R3-01 `hskip`, #4639).
			const successorId = deps.state.playback.currentEntryId;
			const successor = deps.state.entries.find((e) => e.id === successorId);
			if (isMine(successor, actor)) return { ok: true, ...(notice ? { notice } : {}) };
			const data = { turnId: turn.id, by: actor };
			const id = signer.sign(SKIP_UNDO_USE, data, SKIP_UNDO_MS);
			lastSkip = {
				undoId: id,
				skipped: turn,
				successorId,
				was,
				stage: deps.state.stageTurns,
				until: at + SKIP_UNDO_MS
			};
			const undo: UndoToken = {
				id,
				kind: 'skip',
				turnId: turn.id,
				before: { prevId: null, nextId: lastSkip.successorId },
				epochNowTurnId: turn.id,
				expiresAt: new Date(at + SKIP_UNDO_MS).toISOString()
			};
			return { ok: true, ...(notice ? { notice } : {}), undo };
		},

		/** `line.undo` of kind `skip`: the skipped turn back on stage while the stage hasn't changed hands since. Its
		 *  maker or anyone who may skip; anything else that changed the stage reads `undo_expired`. */
		undo(token: UndoToken, opId: string, deps: HubDeps): { ok: true } | { ok: false; code: ErrorCode } {
			const actor = deps.actorSingerId;
			if (!actor) return { ok: false, code: 'not_joined' };
			// The night is ending (D-23): a skip's Undo would put a song back on stage, so it reads as gone.
			if (deps.stageHeld?.()) return { ok: false, code: 'undo_expired' };
			const last = lastSkip;
			let refused: ErrorCode = 'undo_expired';
			const data = signer.take<{ turnId: string; by: string }>(token.id, SKIP_UNDO_USE, (d) => {
				if (!last || last.undoId !== token.id || last.until <= now()) return false;
				if (deps.state.stageTurns !== last.stage) return false;
				if (!deps.mediaById.has(last.skipped.mediaId) || deps.isDeleting?.(last.skipped.mediaId)) return false;
				const skipRefusal = roomRefusal(deps, 'skip');
				if (d.by !== actor && skipRefusal) {
					refused = skipRefusal.code;
					return false;
				}
				return true;
			});
			if (!data || !last) return { ok: false, code: refused };
			lastSkip = null;
			deps.seenOp?.(opId);
			unskip(deps, last.skipped, last.successorId, last.was);
			// The skip gave up the song's claim on the worker, as a remove does (hub.ts `onEntryRemoved`); it takes it back.
			deps.onEntryAdded?.(last.skipped.mediaId, deps.state.entries as QueueEntry[]);
			return { ok: true };
		}
	};
}
