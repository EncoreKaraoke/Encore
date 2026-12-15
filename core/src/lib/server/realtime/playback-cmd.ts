// D-05: the playback ops as room capabilities, the shell around `decide.ts` (#5428): it reads the room, asks `decide`,
// runs the one command it names through `handlePlayerCommand` (whose refusals, the turn moved on, the singer's own
// song or the host's lock, become the op's reject code), then asks `settle` what the room is told. A skip of someone
// else's song mints D-38's `skip` Undo (R3-01). See docs/SERVER.md#playback-ops. Relative imports only: server.ts
// reaches this.

import type { Media, QueueEntry } from '../../contract';
import type { Span } from '../../lyric-gaps';
import type { ErrorCode } from '../../contract/errors';
import type { NoticeWireKey } from '../../contract/notices';
import type { PlaybackOp, UndoToken } from '../../contract/ops';
import type { Signer } from '../signed-token';
import { roomRefusal, type HubDeps } from './hub';
import { decide, settle, type PlayRoom } from './decide';
import { awaitsStart, handlePlayerCommand, skippedAs, unskip, type SkippedAs } from './player';
import { inIntro } from './stage-room';

export const SKIP_UNDO_USE = 'skip-undo';
/** The server's cap (D-38); the phone offers Undo while its 5 s toast is up. */
export const SKIP_UNDO_MS = 10 * 60_000;

export type PlaybackResult =
	| { ok: true; notice?: { key: NoticeWireKey; turnId: string }; undo?: UndoToken }
	| { ok: false; code: ErrorCode; detail?: Record<string, string> };

/** #5676: the song on stage's lyric lines (seconds, its offset in) and its beat onsets (ms), as the room has read them;
 *  null while they are read, or for a song with no timed lyrics. */
export type StageBreaks = (media: Media) => { lines: readonly Span[]; onsetsMs: readonly number[] } | null;

/** The room as `decide` reads it: the stage, its turn and its intro, and the gates on this sender. The song's breaks
 *  only for an op that names one. */
function playRoomOf(deps: HubDeps, op: PlaybackOp, at: number, breaksOf?: StageBreaks): PlayRoom {
	const { playback, entries } = deps.state;
	const stage = playback.currentEntryId;
	const turn = entries.find((e) => e.id === stage);
	const media = 'fromGap' in op && op.fromGap !== undefined ? deps.mediaById.get(turn?.mediaId ?? '') : undefined;
	const read = media ? breaksOf?.(media) : null;
	const breaks = media && read && { ...read, durationSec: media.durationSec ?? 0, positionSec: playheadNow(deps, at) };
	return {
		stage,
		turn,
		isPlaying: playback.isPlaying,
		held: !!playback.heldUntilMs,
		inIntro: inIntro(deps, stage),
		awaitsStart: !!stage && awaitsStart(deps, stage),
		partyStarted: deps.partyStarted?.() !== false,
		playbackLocked: !!roomRefusal(deps, 'playback'),
		...(breaks && { breaks })
	};
}

/** The song's playhead at `at`: the last position, plus the time since a TV reported it while playing. */
function playheadNow(deps: HubDeps, at: number): number {
	const { positionSec, isPlaying } = deps.state.playback;
	const since = deps.state.positionAt;
	return isPlaying && since != null ? positionSec + Math.max(0, at - since) / 1000 : positionSec;
}

export function createPlayback(signer: Signer, now: () => number, breaksOf?: StageBreaks) {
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
			const at = now();
			const room = playRoomOf(deps, op, at, breaksOf);
			const decision = decide(room, op, actor);
			if (!decision.ok) return decision;
			const [{ cmd, asOwner }] = decision.effects;
			const { stage, turn } = room;
			// How the song is now, read before the skip moves the stage on: its Undo puts it back so (#4638, #4677).
			const was = skippedAs(deps, playheadNow(deps, at));
			const sender = asOwner && turn ? { ...deps, actorSingerId: turn.singerId, senderSingerId: actor } : deps;
			const refused = handlePlayerCommand(cmd, sender);
			if (refused) return { ok: false, code: refused };
			const successorId = deps.state.playback.currentEntryId;
			const settled = settle(room, op, actor, decision.start, {
				stage: successorId,
				backInIntro: inIntro(deps, stage),
				successor: deps.state.entries.find((e) => e.id === successorId)
			});
			if (!settled.ok || !settled.undoFor) return settled;
			const { notice, undoFor: skipped } = settled;
			const id = signer.sign(SKIP_UNDO_USE, { turnId: skipped.id, by: actor }, SKIP_UNDO_MS);
			// A skip that throws leaves the one before it as the skip to take back (#5740).
			const before = lastSkip;
			deps.state.onRollback(() => (lastSkip = before));
			lastSkip = {
				undoId: id,
				skipped,
				successorId,
				was,
				stage: deps.state.stageTurns,
				until: at + SKIP_UNDO_MS
			};
			const undo: UndoToken = {
				id,
				kind: 'skip',
				turnId: skipped.id,
				before: { prevId: null, nextId: lastSkip.successorId },
				epochNowTurnId: skipped.id,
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
			// A command that throws gives the token and the skip back, so the Undo can be tapped again (#5740).
			const data = signer.take<{ turnId: string; by: string }>(
				token.id,
				SKIP_UNDO_USE,
				(d) => {
					if (!last || last.undoId !== token.id || last.until <= now()) return false;
					if (deps.state.stageTurns !== last.stage) return false;
					if (!deps.mediaById.has(last.skipped.mediaId) || deps.isDeleting?.(last.skipped.mediaId)) return false;
					const skipRefusal = roomRefusal(deps, 'skip');
					if (d.by !== actor && skipRefusal) {
						refused = skipRefusal.code;
						return false;
					}
					return true;
				},
				(undo) => deps.state.onRollback(undo)
			);
			if (!data || !last) return { ok: false, code: refused };
			deps.state.onRollback(() => (lastSkip = last));
			lastSkip = null;
			deps.seenOp?.(opId);
			unskip(deps, last.skipped, last.successorId, last.was);
			// The skip gave up the song's claim on the worker, as a remove does (hub.ts `onEntryRemoved`); it takes it back.
			deps.onEntryAdded?.(last.skipped.mediaId, deps.state.entries as QueueEntry[]);
			return { ok: true };
		}
	};
}
