// Player commands: mutate authoritative playback state and broadcast playback:state. Split by #5852 into
// player-decide.ts (reads and the command gate), player-stage.ts (the shared stage), player-transport.ts (which song is
// on stage, its intro and its end) and this file (the commands and the TV's telemetry), imported in that order. This
// file re-exports what the others give the rest of the server, so callers import `player` as before.

import {
	clampKeyShift,
	isTvBackgroundStyle,
	clampGuideLevel,
	hasGuidingTrack,
	isPlayable,
	type PlayerCommand,
	type QueueEntry,
	type ServerEvent
} from '../../contract';
import type { HubDeps } from './hub';
import { HELD_SEC, REANCHOR_SEC } from './playhead-jump';
import { inIntro, roomOf } from './stage-room';
import {
	endOf,
	heardKey,
	nextToStart,
	nowMs,
	onStage,
	parkAt,
	parkedAtEnd,
	refusalOf,
	type PlayerRefusal
} from './player-decide';
import {
	beginSinging,
	confirmStart,
	dropIntro,
	heardTv,
	movedPlayhead,
	playing,
	publishQueue,
	songStart,
	takePausedIntro
} from './player-stage';
import { advance, beginIntro, emitNowPlaying, leaveIntro, reIntro, startHeld } from './player-transport';

export {
	awaitsStart,
	callingNow,
	isResumed,
	LEAD_IN_HANDOVER_SEC,
	LEAD_IN_MIN_SEC,
	leadInEndsAt,
	skippedAs,
	TAP_ONLY_START_SEC,
	type SkippedAs
} from './player-decide';
export { nowPlayingEvent, publishQueue } from './player-stage';
export {
	emitNowPlaying,
	END_CHECK_MS,
	END_GRACE_MS,
	END_GRACE_NO_TV_MS,
	endStage,
	HOLD_FALLBACK_MS,
	introBack,
	introLater,
	landMadeKey,
	onTvHello,
	playSwapped,
	reconcileOnReady,
	resumeWait,
	START_CONFIRM_MS,
	unskip
} from './player-transport';

/** #5674 (conductor ruling, Dec 14): someone else's key or guide plays live but is not remembered for the singer. The
 *  first such change keeps the turn's own values aside; the turn's own later changes update them. */
function keepOwnSound(
	deps: HubDeps,
	id: string,
	othersSong: boolean,
	change: { keyShift: number } | { guideLevel: number | null }
): void {
	const room = roomOf(deps.state);
	const { keyShift, guideLevel } = deps.state.playback;
	if (room.ownSound?.id !== id) {
		if (!othersSong) return;
		room.ownSound = { id, keyShift, guideLevel };
		return;
	}
	if (!othersSong) Object.assign(room.ownSound, change);
}

/** #5674 (G-26 §7): who set the key or guide now on stage. A change that moves it names its sender, the singer and a
 *  joined partner included, so each singer's phone hears of the other's (none for the admin channel's); one that moves
 *  nothing keeps whoever it named. */
function soundBy(deps: HubDeps, moved: boolean, was: string | null | undefined): string | null {
	return moved ? (deps.senderSingerId ?? deps.actorSingerId ?? null) : (was ?? null);
}

export function handlePlayerCommand(
	cmd: PlayerCommand,
	deps: HubDeps,
	sendToOrigin?: (e: ServerEvent) => void
): PlayerRefusal | null {
	// A malformed frame must be dropped here, not dereferenced — same invariant as the queue path.
	if (!cmd || typeof cmd !== 'object' || typeof cmd.cmd !== 'string') return null;
	const { state } = deps;
	const refused = refusalOf(cmd, deps);
	if (refused) {
		if (refused.tell) sendToOrigin?.(refused.tell);
		return refused.code;
	}
	const { cur, othersSong } = onStage(deps);
	// A person took the transport, so the notice's hold is no longer the server's to lift. Key, guide and background
	// leave it: they change the song, not whether it plays.
	let intro: QueueEntry | null = null;
	if (cmd.cmd === 'play' || cmd.cmd === 'pause' || cmd.cmd === 'skip' || cmd.cmd === 'restart') {
		delete roomOf(state).heldForNotice;
		if (state.playback.heldUntilMs) state.setPlayback({ heldUntilMs: null });
		// #4641: the song waits for its singer's Start still, whatever else the transport did to its intro.
		intro = takePausedIntro(deps) ?? (inIntro(deps, state.playback.currentEntryId) ? (cur ?? null) : null);
	}
	switch (cmd.cmd) {
		case 'play': {
			if (!state.playback.currentEntryId) {
				// A person's Play while a between-songs card is up ends the card and starts the turn (#5264): it is not a
				// tap that does nothing.
				if (deps.cardsDue?.()) deps.endCards?.();
				const next = nextToStart(deps);
				if (next) {
					beginSinging(deps, next);
					state.setPlayback({ ...songStart(next, deps), currentEntryId: next.id, isPlaying: true });
					beginIntro(deps, next);
					publishQueue(deps); // it just left `queued`
					break;
				}
				// Must NOT latch isPlaying:true onto a null currentEntryId: hydrate does not self-heal that
				// illegal state, only the DANGLING case.
				state.setPlayback({ isPlaying: false });
				break;
			}
			// Start (D-37): play on a song in its intro ends the intro and stamps when the song began. Another guest's
			// leaves it to the singer and the countdown; the host's and the admin channel's (no singer) start it now.
			const guest = othersSong && !!deps.actorSingerId && !deps.isHost?.();
			if (inIntro(deps, state.playback.currentEntryId)) {
				if (!guest) leaveIntro(deps);
			}
			// On a song already playing (a second phone's Play on a resume) there is nothing to start: writing `isPlaying`
			// would move the playhead to the TV's last report, up to a report behind the audio, and the TV would seek back
			// to it (#4419).
			// Another guest's Resume after a pause in the intro goes back to it; the singer's, the host's and the admin
			// channel's are a Start (#4641).
			else if (intro && guest) reIntro(deps, intro, state.playback.positionSec);
			else if (!state.playback.isPlaying) state.setPlayback(playing(deps));
			break;
		}
		case 'pause':
			dropIntro(deps);
			if (intro) roomOf(state).pausedIntro = intro.id;
			// D-05: "Paused by {a}" names whoever sent it (none for a pause no person sent).
			state.setPlayback({ isPlaying: false, pausedBy: deps.senderSingerId ?? deps.actorSingerId ?? null });
			break;
		case 'restart':
			// Mirrors `play`'s idle-room guard: settle stopped rather than latch (null, true). A restart starts it now.
			dropIntro(deps);
			if (intro) reIntro(deps, intro);
			else if (state.playback.currentEntryId) state.setPlayback({ positionSec: 0, ...playing(deps) });
			else state.setPlayback({ positionSec: 0, isPlaying: false });
			movedPlayhead(deps);
			break;
		case 'seek':
			// Math.max(0, NaN) is NaN, and a NaN reaching the NOT NULL position_sec column throws out of the
			// debounced write-behind timer.
			// #4664: no further than the song's end, so a huge position isn't kept; a song of no known length isn't capped.
			// #4538: a seek to the end or past it parks the song just before it (#6329), paused, so the TV's `ended` can't
			// move the line on: that would be a skip without Who can skip.
			if (Number.isFinite(cmd.positionSec)) {
				const sec = endOf(deps, cur);
				const to = Math.max(0, cmd.positionSec);
				if (sec > 0 && to >= sec)
					state.setPlayback({
						positionSec: parkAt(sec),
						isPlaying: false,
						pausedBy: deps.senderSingerId ?? deps.actorSingerId ?? null
					});
				else state.setPlayback({ positionSec: to });
				movedPlayhead(deps);
			}
			break;
		case 'skip':
			advance(deps, cmd.sung ? 'finished' : 'skipped');
			break;
		case 'key': {
			// Only for a song whose stems are ready — nothing to re-pitch before separation. Its lyrics don't matter: a
			// lyrics fix on the song on stage re-times them, and the key still applies (#5755). A key the song can't take
			// is refused, not acked: an ack would show a key that never moved.
			const cur = state.entries.find((e) => e.id === state.playback.currentEntryId);
			const media = cur && deps.mediaById.get(cur.mediaId);
			if (!cur || !media || !isPlayable(media)) {
				sendToOrigin?.({ type: 'player:stale', cmd: cmd.cmd });
				return 'stale';
			}
			const keyShift = clampKeyShift(cmd.semitones);
			if (keyShift !== state.playback.keyShift) deps.onKeyChanged?.(cur.id);
			keepOwnSound(deps, cur.id, othersSong, { keyShift });
			const { keyShift: was, keyBy } = state.playback;
			state.setPlayback({ keyShift, keyBy: soundBy(deps, keyShift !== was, keyBy) });
			// #5645: a TV that can't shift live swaps to the key's made file, or plays on in the key it has.
			if (deps.tvCanKey?.() === false) state.setPlayback({ bakedKey: heardKey(deps, cur.mediaId) });
			break;
		}
		case 'background': {
			// ALLOWLISTED, never trusted: this reaches setPlayback, which write-behinds into SQLite. An
			// unrecognized value is IGNORED rather than rejected, so a malformed cosmetic frame does not
			// tear down the socket.
			if (cmd.style === null || isTvBackgroundStyle(cmd.style)) {
				state.setPlayback({ background: cmd.style });
			}
			break;
		}
		case 'guide': {
			// Gates on hasGuidingTrack, not just readiness: a song separated before the guide ref existed
			// has nothing to turn up, so it is refused like the key above (#5755). Clamped, not trusted, for the same
			// reason as background above.
			const cur = state.entries.find((e) => e.id === state.playback.currentEntryId);
			const media = cur && deps.mediaById.get(cur.mediaId);
			if (!cur || !media || !hasGuidingTrack(media)) {
				sendToOrigin?.({ type: 'player:stale', cmd: cmd.cmd });
				return 'stale';
			}
			const guideLevel = clampGuideLevel(cmd.level);
			keepOwnSound(deps, cur.id, othersSong, { guideLevel });
			const { guideLevel: was, guideBy } = state.playback;
			state.setPlayback({ guideLevel, guideBy: soundBy(deps, guideLevel !== was, guideBy) });
			break;
		}
	}
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	emitNowPlaying(deps);
	return null;
}

export interface TvTelemetry {
	positionSec: number;
	ended?: boolean;
	/** The TV could not play the song. Moves the room on like `ended`, under the same entryId rule, but keeps the turn. */
	failed?: boolean;
	/** The TV's Skipped notice has cleared: start the song a failure held. Names that song, or does nothing. */
	resume?: boolean;
	/** A `playing` frame. Past 0 s it is the TV's proof the song started. */
	playing?: boolean;
	/** A `paused` frame: where the TV's audio stopped once the room's pause reached it (#3586). */
	paused?: boolean;
	/** The TV's media element began playing: the quickest proof, and it carries no position. */
	started?: boolean;
	/** Optional for a position frame. REQUIRED for `ended`, which is ignored without it. When present, a frame
	 *  naming an entry that is no longer currentEntryId is stale and ignored, so one bad track cannot consume
	 *  the next singer's turn. */
	entryId?: string;
	/** The `Now.headRev` the TV played under when it measured. Older than the playhead's last move, the frame's position
	 *  is from before that move reached the TV, and is dropped (#4207). Absent (an older TV) is applied as before. */
	headRev?: number;
}

// Once per process: a stale TV would otherwise send one of these per song.
let warnedIdlessEnded = false;

/** The authoritative position advances on what ACTUALLY happened on screen. */
export function handleTelemetry(t: TvTelemetry, deps: HubDeps): void {
	// Same envelope hazard as the command paths.
	if (!t || typeof t !== 'object') return;
	const { state } = deps;
	// A frame naming an entry that is no longer currentEntryId is stale: act on NOTHING it says, or
	// `ended` double-advances and position seeks using the old song's playhead.
	if (t.entryId !== undefined && t.entryId !== state.playback.currentEntryId) return;
	if (t.resume) {
		if (t.entryId !== undefined) startHeld(deps, t.entryId);
		return;
	}
	if (t.started) {
		if (t.entryId !== undefined) {
			confirmStart(deps, t.entryId);
			heardTv(deps, t.entryId);
		}
		return;
	}
	if (t.ended || t.failed) {
		// Both must name the entry they are about: an id-less one would skip whoever is current.
		if (t.entryId === undefined) {
			if (!warnedIdlessEnded) {
				warnedIdlessEnded = true;
				console.warn('[telemetry] ignored an ended or failed with no entryId; is a TV running a stale page?');
			}
			return;
		}
		// About a playhead the room has left (a Restart or seek after it, #4650): the TV, moved there, speaks again. A
		// move to no new place (a pause, a resume) has the TV say `ended` again under it (stageAudio.ts).
		if (t.headRev !== undefined && t.headRev < state.headRev) return;
		// #4538: a song parked at its end by a seek waits there; a Play from there is what ends it.
		if (t.ended && parkedAtEnd(deps)) return;
		advance(deps, t.failed ? 'failed' : 'finished');
		deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
		emitNowPlaying(deps);
		return;
	}
	// A report the TV sent before the playhead's last move (a seek, a pause or play) reached it says where the TV was,
	// not where the room is: kept, it undid the seek, and the next broadcast sent the TV back (#4207). It neither sets
	// the position nor stamps its time (#4191), and moves no anchor; the TV's next report, under the move, does.
	if (t.headRev !== undefined && t.headRev < state.headRev) return;
	const held = state.playback.positionSec;
	// setPosition does NOT bump rev, so the ~4Hz ontimeupdate stream cannot desync localRev into a resync storm.
	// A report of the song playing on is true when it came, and the playhead runs on from then (#4191).
	state.setPosition(t.positionSec, t.playing && t.entryId && state.playback.isPlaying ? nowMs(deps) : undefined);
	if (t.entryId) heardTv(deps, t.entryId);
	// The room paused on the TV's last report, but its audio ran on until the pause reached it: the phones hold where
	// it really stopped, and a resume starts there (#3586). Once per pause, so it is no stream.
	if (t.paused && t.entryId && !state.playback.isPlaying && Math.abs(state.playback.positionSec - held) > HELD_SEC)
		deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	if (!t.playing || !t.entryId) return;
	const moved = reanchor(deps, t.entryId, t.positionSec, t.headRev === state.headRev);
	// Past 0, not at it: a dead file's element can report 0 without ever playing. One broadcast tells both.
	const confirmed = t.positionSec > 0 && confirmStart(deps, t.entryId);
	if (moved && !confirmed) deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
}

/** At most one re-anchor a second, however a stalling TV's reports jitter. */
const REANCHOR_EVERY_MS = 1_000;

/** A TV that started late after a resume, or stalled, is off what the phones were told by more than REANCHOR_SEC:
 *  the room hears its playhead again, and the phones' diffs (`drifted`) re-anchor on it. A song's first report past 0
 *  moves the playhead itself: its start told the room the song ran from the play, but the TV's audio starts a beat
 *  later, under any drift the diffs pass on, so every copy and phone ran that beat early (#4226). Only a report under
 *  the playhead's last move (`current`) moves it: one with no `headRev` may be from before a seek, and would undo it. */
function reanchor(deps: HubDeps, entryId: string, sec: number, current: boolean): boolean {
	const at = nowMs(deps);
	const was = roomOf(deps.state).anchor;
	const first = !was || was.entryId !== entryId;
	if (!first) {
		if (at - was.at < REANCHOR_EVERY_MS) return false;
		if (Math.abs(was.sec + (at - was.at) / 1000 - sec) <= REANCHOR_SEC) return false;
	} else if (sec <= 0 || !deps.state.playback.isPlaying) return false;
	roomOf(deps.state).anchor = { entryId, sec, at };
	if (!first) return true;
	if (!current) return false;
	// A move of the playhead (`headRev`), so every diff passes it on, still running from the report (#4191).
	deps.state.setPlayback({ positionSec: sec });
	deps.state.setPosition(sec, at);
	return true;
}
