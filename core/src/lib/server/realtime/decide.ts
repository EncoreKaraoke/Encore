// #5428 (Re-arch B, slice 1a): the room's rules for a command, as pure functions of the room as read and the intent.
// No I/O, no clock and no state written here: the shell (`playback-cmd.ts`) reads the room, asks `decide`, runs the
// effects it names, then asks `settle` what the room is told. See docs/SERVER.md#one-decision-per-command.
// Relative imports only: server.ts reaches this.

import type { PlayerCommand, QueueEntry } from '../../contract';
import type { ErrorCode } from '../../contract/errors';
import type { NoticeWireKey } from '../../contract/notices';
import type { PlaybackOp } from '../../contract/ops';
import { controlOf, ownsControl } from '../../contract/controls';
import { inGap, skipGap, skipLanding, SKIP_TAKEN_SEC, type Span } from '../../lyric-gaps';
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
	/** #5676 Skip a break: the song on stage's lyric lines (seconds, its offset in), its length, its beat onsets and the
	 *  playhead now. Read only for an op with `fromGap`; null when its lyrics aren't read yet or it has none. */
	breaks?: Breaks | null;
}

export interface Breaks {
	lines: readonly Span[];
	durationSec: number;
	onsetsMs: readonly number[];
	positionSec: number;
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
			notice?: PlayNotice;
			/** A skip of someone else's song: the turn its Undo (D-38) puts back. */
			undoFor?: QueueEntry;
	  };

const NOTICE: Partial<Record<PlaybackOp['op'], NoticeWireKey>> = {
	'play.pause': 'notice.pause',
	'play.resume': 'notice.play',
	'play.restart': 'notice.restart',
	'play.skip': 'notice.skip'
};

/** #5676: the break a `fromGap` names, as `notice.skipGap` says it ("Jo skipped the solo"). */
export type GapPart = 'intro' | 'solo' | 'outro';

/** The notice an applied op sends the room, naming the turn it touched. */
export type PlayNotice = { key: NoticeWireKey; turnId: string; what?: GapPart };

/** The notice an applied op sends: a break skip names its part (the gap before line 0 is the intro). */
function noticeOf(op: PlaybackOp, turnId: string): { notice?: PlayNotice } {
	if ('fromGap' in op && op.fromGap !== undefined) {
		// Its Undo says nothing; the room drops the skip's notice instead.
		if (op.op === 'play.seek' && op.undo) return {};
		const what = op.op === 'play.skip' ? 'outro' : op.fromGap === 0 ? 'intro' : 'solo';
		return { notice: { key: 'notice.skipGap', turnId, what } };
	}
	const key = NOTICE[op.op];
	return key ? { notice: { key, turnId } } : {};
}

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
			// An outro skip (checked by `breakSkip`): every line was sung, so it counts as sung (#5676).
			return { cmd: 'skip', entryId: op.turnId, ...(op.fromGap !== undefined && { sung: true as const }) };
		case 'play.end-mine':
			return { cmd: 'skip', entryId: op.turnId };
		case 'play.seek':
			// An intro or solo skip (checked by `breakSkip`) is a skip to the room's locks (#5676).
			return {
				cmd: 'seek',
				entryId: op.turnId,
				positionSec: op.toSec,
				...(op.fromGap !== undefined && { gap: true as const })
			};
		case 'play.key':
			return { cmd: 'key', entryId: op.turnId, semitones: op.keyShift };
		case 'play.guide':
			return { cmd: 'guide', entryId: op.turnId, level: op.level };
	}
}

const isMine = (turn: QueueEntry | undefined, actor: string) => !!turn && turnRole(turn, actor) !== null;

/** Does the sender send `op` as the turn's own? Its singer, always. A joined partner for D-37's Start and the song's
 *  key and guide, which are theirs on stage too (DL-BLD-188, superseding DL-OWN-11 there), and an intro or solo skip
 *  (#5676): never locked for them (`ownsControl`). End song, the outro and the transport stay the singer's, so for
 *  those the partner is the room. */
function sendsAsOwner(op: PlaybackOp, room: PlayRoom, actor: string): boolean {
	const role = room.turn ? turnRole(room.turn, actor) : null;
	if (role === 'singer') return true;
	if (role === 'partner' && op.op === 'play.resume' && room.awaitsStart && turnRight('start', role)) return true;
	// #5676: an intro or solo skip (and its Undo) lands in a gap; the outro's `play.skip` is not one.
	const at = { gap: op.op === 'play.seek' && op.fromGap !== undefined };
	const control = controlOf(op.op, at);
	return !!control && ownsControl(control, role, at);
}

/** #5676 Skip a break: an op with `fromGap` checked against the gap it names, the same rule the phones show Skip by
 *  (`lyric-gaps.ts`). Stale unless the playhead is still in that gap with more than `SKIP_TAKEN_SEC` of it left. A seek
 *  lands where the server says; the outro has no line to land before, so its skip is `play.skip`, which ends the song
 *  under Who can skip (a seek past the last line would park the song at its end instead, #4538). A seek's Undo
 *  (`undo`) goes back within the same gap, while the playhead hasn't reached its next line; the phone floors `toSec`. */
function breakSkip(room: PlayRoom, op: PlaybackOp): PlaybackOp | Refused {
	if (!('fromGap' in op) || op.fromGap === undefined) return op;
	const b = room.breaks;
	const gap = b ? skipGap(b.lines, b.durationSec, op.fromGap) : null;
	if (op.op === 'play.seek' && op.undo) {
		if (!b || !gap || b.positionSec < gap.from || b.positionSec >= gap.to) return { ok: false, code: 'stale' };
		return op.toSec >= Math.floor(gap.from) && op.toSec < gap.to ? op : { ok: false, code: 'bad_request' };
	}
	if (!b || !gap || !inGap(gap, b.positionSec, SKIP_TAKEN_SEC)) return { ok: false, code: 'stale' };
	if ((op.op === 'play.skip') !== (gap.next === b.lines.length)) return { ok: false, code: 'bad_request' };
	return op.op === 'play.seek' ? { ...op, toSec: skipLanding(gap, b.onsetsMs) } : op;
}

/** D-05: one playback op from the joined singer `actor`, refused or turned into the engine command it sends. */
export function decide(room: PlayRoom, sent: PlaybackOp, actor: string): PlayDecision {
	// D-39: nothing plays before the party starts; every playback op waits (ruling R24: retryable `starting`).
	if (!room.partyStarted) return { ok: false, code: 'starting', detail: { reason: 'not-started' } };
	const { stage, turn } = room;
	if ('turnId' in sent && sent.turnId !== stage) return { ok: false, code: 'stale' };
	const op = breakSkip(room, sent);
	if ('ok' in op) return op;
	// End song is the singer's alone, never a duet partner's (DL-OWN-11).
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
		// The engine reads a joined partner as someone else, which they are, but for Start and their key and guide (D-07, DL-BLD-188).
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
	const notice = stage ? noticeOf(op, stage) : {};
	// Your own song, or your own turn started next: that isn't undone, so no token (R3-01 `hskip`, #4639).
	if (op.op !== 'play.skip' || !turn || isMine(turn, actor) || isMine(after.successor, actor))
		return { ok: true, ...notice };
	return { ok: true, ...notice, undoFor: turn };
}
