// #5428 (Re-arch B, slice 1a): the room's rules for a command, as pure functions of the room as read and the intent.
// No I/O, no clock and no state written here: the shell (`playback-cmd.ts`) reads the room, asks `decide`, runs the
// effects it names, then asks `settle` what the room is told. See docs/SERVER.md#one-decision-per-command.
// Relative imports only: server.ts reaches this.

import type { PlayerCommand, QueueEntry } from '../../contract';
import type { ErrorCode } from '../../contract/errors';
import type { NoticeWireKey } from '../../contract/notices';
import type { PlaybackOp } from '../../contract/ops';
import { turnRight, turnRole } from './duet-op';

/** The room as a playback op reads it, before anything is applied. */
export interface PlayRoom {
	/** The turn on stage (`currentEntryId`), and its entry when it resolves. */
	stage: string | null;
	turn: QueueEntry | undefined;
	isPlaying: boolean;
	/** A failure hold is up (the Skipped notice before the next song). */
	held: boolean;
	/** The song on stage is in its intro, or awaits its singer's Start (D-37). */
	inIntro: boolean;
	awaitsStart: boolean;
	/** D-39: false until the party starts. */
	partyStarted: boolean;
	/** The host's lock refuses this sender `playback` (D-02). */
	playbackLocked: boolean;
}

/** What `decide` does to the room: for the playback ops, one command to the stage's engine. `asOwner`: sent as the
 *  turn's own (its singer, or a joined partner for Start and the guide), so the engine reads its singer as the actor. */
export type PlayEffect = { kind: 'player'; cmd: PlayerCommand; asOwner: boolean };

export type Refused = { ok: false; code: ErrorCode; detail?: Record<string, string> };

export type PlayDecision =
	| Refused
	| {
			ok: true;
			effects: [PlayEffect];
			/** D-37 Start: a resume of a song in its intro. The singer's own moment, so no notice goes with it. */
			start: boolean;
	  };

/** The room as `settle` reads it, after the effects ran. */
export interface PlayAfter {
	stage: string | null;
	/** The turn that was on stage is in its intro again. */
	backInIntro: boolean;
	/** The turn on stage now, when it resolves. */
	successor: QueueEntry | undefined;
}

export type PlaySettled =
	| Refused
	| {
			ok: true;
			notice?: { key: NoticeWireKey; turnId: string };
			/** A skip of someone else's song: the turn its Undo (D-38) puts back. */
			undoFor?: QueueEntry;
	  };

const NOTICE: Partial<Record<PlaybackOp['op'], NoticeWireKey>> = {
	'play.pause': 'notice.pause',
	'play.resume': 'notice.play',
	'play.restart': 'notice.restart',
	'play.skip': 'notice.skip'
};

/** The engine's command for an op on the turn `now`. */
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

const isMine = (turn: QueueEntry | undefined, actor: string) => !!turn && turnRole(turn, actor) !== null;

/** Does the sender send `op` as the turn's own? Its singer, always. A joined partner only for D-37's Start and the
 *  turn's one guide level, which either singer sets (DL-OWN-11, #5337): the key, End song and the transport stay the
 *  singer's, so the partner is the room. */
function sendsAsOwner(op: PlaybackOp, room: PlayRoom, actor: string): boolean {
	const role = room.turn ? turnRole(room.turn, actor) : null;
	if (role !== 'partner') return role === 'singer';
	if (op.op === 'play.guide') return turnRight('guide', role);
	return op.op === 'play.resume' && room.awaitsStart && turnRight('start', role);
}

/** D-05: one playback op from the joined singer `actor`, refused or turned into the engine command it sends. */
export function decide(room: PlayRoom, op: PlaybackOp, actor: string): PlayDecision {
	// D-39: nothing plays before the party starts; every playback op waits (ruling R24: retryable `starting`).
	if (!room.partyStarted) return { ok: false, code: 'starting', detail: { reason: 'not-started' } };
	const { stage, turn } = room;
	if ('turnId' in op && op.turnId !== stage) return { ok: false, code: 'stale' };
	// End song is the singer's alone, never a duet partner's (DL-OWN-11); the engine checks key and guide the same way.
	if (op.op === 'play.end-mine' && !turnRight('end', turn ? turnRole(turn, actor) : null))
		return { ok: false, code: 'not_yours' };
	const owner = sendsAsOwner(op, room, actor);
	// Only for a caller who may send it: a locked one still hears `locked`, from the engine.
	const may = !!turn && (owner || !room.playbackLocked);
	// D-37: a resume of a song already playing resumes nothing, so the second of two Starts (both singers of a duet, or
	// two phones) reads stale.
	if (op.op === 'play.resume' && may && room.isPlaying) return { ok: false, code: 'stale' };
	// Nor does a pause of a song already paused: no second notice, and "Paused by" keeps who paused it. A song in its
	// intro or a failure hold is not playing either, and a pause there still does something.
	if (op.op === 'play.pause' && may && !room.isPlaying && !room.held && !room.inIntro)
		return { ok: false, code: 'stale' };
	return {
		ok: true,
		// The engine reads a joined partner as someone else, which they are, but for Start and their guide (D-07).
		effects: [{ kind: 'player', cmd: commandOf(op, stage ?? ''), asOwner: !!turn && owner }],
		start: op.op === 'play.resume' && room.inIntro
	};
}

/** What the room is told of an applied op: its notice, and the turn a skip's Undo puts back. */
export function settle(room: PlayRoom, op: PlaybackOp, actor: string, start: boolean, after: PlayAfter): PlaySettled {
	const { stage, turn } = room;
	// #5494: a Play on an idle stage that found no song to start is no ack, or the phone's tap reads as dead.
	if (!stage && !after.stage) return { ok: false, code: 'stale' };
	// #4641, #4698: a resume or restart that left the song in its intro played nothing, so the room hears no notice.
	if (start || ((op.op === 'play.resume' || op.op === 'play.restart') && after.backInIntro)) return { ok: true };
	const key = NOTICE[op.op];
	const notice = key && stage ? { notice: { key, turnId: stage } } : {};
	// Your own song, or your own turn started next: that isn't undone, so no token (R3-01 `hskip`, #4639).
	if (op.op !== 'play.skip' || !turn || isMine(turn, actor) || isMine(after.successor, actor))
		return { ok: true, ...notice };
	return { ok: true, ...notice, undoFor: turn };
}
