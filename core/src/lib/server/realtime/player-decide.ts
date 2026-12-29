// The player's decisions (#5428, #5852): reads of the room that change nothing, and the gate a player command passes
// before it does. The writes are player-stage.ts, player-transport.ts and player.ts, which import this one way.

import type { PlayerCommand, PlaybackState, QueueEntry, ServerEvent } from '../../contract';
import { DEFAULT_ROOM_SETTINGS } from '../../contract/core/settings';
import { controlNeeded, othersMaySkip, type ControlledOp } from '../../contract/controls';
import type { ErrorCode } from '../../contract/errors';
import { nextPlayable } from '../rotation';
import type { HubDeps, RoomRead } from './hub';
import { orderingOf, roomRefusal } from './queue-refusals';
import { partnerNotReady } from './duet-op';
import { firstLineSec } from './lead-in';
import { playableMadeKey } from '../media/made-keys';
import { inIntro, roomOf, stageRead } from './stage-room';

export const nowMs = (deps: HubDeps) => deps.now?.() ?? Date.now();

/** #5645: the key a TV that can't shift live plays for the stage song at `playback.keyShift`: its made file, the
 *  original at 0, else the key it plays now until a worker has made the new one. */
export function heardKey(deps: Pick<HubDeps, 'state' | 'mediaById'>, mediaId: string): number {
	const { keyShift, bakedKey = 0 } = deps.state.playback;
	if (keyShift === 0) return 0;
	return playableMadeKey(deps.mediaById.get(mediaId), keyShift)?.key ?? bakedKey;
}

/**
 * "currentEntryId does not resolve" covers null (never started) and DANGLING (a client remove/status
 * pruned the playing entry without touching playback). Idle + playable → start it. Idle + dangling +
 * nothing playable → CLEAR the dangling id, or auto-start stays gated forever.
 */
/** The turn that would start now: none while End the night's Undo is open (D-23), so nothing new starts then, nor while
 *  the TV shows a between-songs card (#5264): the hub starts it when the last card ends. Nor while boot re-encodes its
 *  song's stems (#5509): the pass starts it when that song is done. */
export function nextToStart(deps: HubDeps): QueueEntry | null {
	if (deps.stageHeld?.()) return null;
	const next = nextPlayable(deps.state.entries, deps.mediaById, orderingOf(deps)).next ?? null;
	return next && (deps.cardsDue?.() || deps.stemsBusy?.(next.mediaId)) ? null : next;
}

/**
 * D-37, the intro. A song whose singer or joined partner holds a phone that shows Start (its `hello` said so) waits,
 * paused at 0, for their Start (`play.resume`). At the end of the countdown (`autoStartSec`, or `TAP_ONLY_START_SEC`
 * when the room says "tap only") the server starts it itself, so a phone asleep in a pocket never stalls the room (the
 * conductor's default while EncoreUI rules on it; D-37 has the phone send it). A singer with no Start to tap is called
 * on the TV for the room's `callWaitSec` instead (#5161, `callsFor`); every other song starts at once. One intro per room state,
 * numbered like the failure hold.
 */
/** "Tap only" still never stalls the room: the server starts the song after the longest countdown the room may set. */
export const TAP_ONLY_START_SEC = 30;

/** In its intro, or paused there and not started since (#4641): a Resume now is D-37's Start. */
export function awaitsStart(deps: Pick<RoomRead, 'state'>, id: string): boolean {
	const { playback } = deps.state;
	if (inIntro(deps, id)) return true;
	return stageRead(deps.state).pausedIntro === id && playback.currentEntryId === id && playback.startedAt === null;
}

/** Does a phone of the song `id`'s singers show its Start? */
export function startShown(deps: Pick<HubDeps, 'state' | 'showsStart'>, id: string): boolean {
	const entry = deps.state.entries.find((e) => e.id === id);
	return !!entry && !!deps.showsStart?.([entry.singerId, ...(entry.partnerId ? [entry.partnerId] : [])]);
}

/** #5161: how long the TV calls a singer who has no Start to tap (away, or no phone showing it): the room's
 *  `callWaitSec`. 0 turns the call off. */
export function callMs(deps: HubDeps): number {
	return (deps.getSettings?.().room.callWaitSec ?? DEFAULT_ROOM_SETTINGS.callWaitSec) * 1000;
}

/** #5161, DL-BLD-315: the song on stage is in a call and its singers still have no Start to tap (no phone of theirs
 *  shows it, or they are all away), so T-03 reads "Calling" (`now.calling`). False the moment a phone shows Start. */
export function callingNow(deps: Pick<HubDeps, 'state' | 'showsStart' | 'singerAway'>): boolean {
	const { state } = deps;
	const id = state.playback.currentEntryId;
	if (!stageRead(state).introFor?.call || !inIntro(deps, id)) return false;
	const entry = state.entries.find((e) => e.id === id);
	if (!entry) return false;
	const singers = [entry.singerId, ...(entry.partnerId ? [entry.partnerId] : [])];
	return !startShown(deps, entry.id) || singers.every((s) => deps.singerAway?.(s));
}

/** DL-OWN-22 (04 TV-78, 03 D-37 Intro timing): the lead-in path is taken when the song's first sung line starts 3 s or
 *  more in, the intro would end by itself (`autoStartSec > 0`), and nothing holds it (a partner not ready, a night
 *  ending, no TV: #4683's hold). Else null: the count path. */
export const LEAD_IN_MIN_SEC = 3;
/** T-04 takes over this long before the first sung line, so that line shows as "next" before it lights. */
export const LEAD_IN_HANDOVER_SEC = 2;
export function leadInSec(deps: HubDeps, entry: QueueEntry): number | null {
	if ((deps.getSettings?.().room.autoStartSec ?? 0) <= 0) return null;
	if (deps.stageHeld?.() || deps.tvConnected?.() === false || partnerNotReady(deps, entry.id)) return null;
	const sec = firstLineSec(deps.mediaById.get(entry.mediaId));
	return sec !== null && sec >= LEAD_IN_MIN_SEC ? sec : null;
}

/** When T-03 hands the song on stage to T-04 on the lead-in path, or null when it is not on it. Any move of the
 *  playhead since it started (a pause, a seek, a restart, the next song) ends it: the stage is T-04's from then. */
export function leadInEndsAt(deps: Pick<HubDeps, 'state'>): number | null {
	const { state } = deps;
	const l = roomOf(state).leadIn;
	if (!l || l.id !== state.playback.currentEntryId || l.headRev !== state.headRev) return null;
	return l.until;
}

/** #5161: a singer with no Start is called by name, not played to an empty mic. Not a room song (nobody is called),
 *  nor the last turn (nobody waits), nor where no TV shows T-03 (the old /tv starts songs at once). */
export function callsFor(deps: HubDeps, entry: QueueEntry): boolean {
	if (entry.forRoom || !deps.tvShowsIntro?.()) return false;
	const own = (e: QueueEntry) => e.id === entry.id;
	return nextPlayable(deps.state.entries, deps.mediaById, orderingOf(deps), own).next != null;
}

/** The intro's countdown: the room's `autoStartSec`, or the longest one when it says "tap only". */
export function introMs(deps: HubDeps): number {
	const sec = deps.getSettings?.().room.autoStartSec ?? 0;
	return (sec > 0 ? sec : TAP_ONLY_START_SEC) * 1000;
}

/** True while the song on stage is the one a skip's Undo put back: its "You're up" went out when it first started,
 *  and the TV's confirm of the resumed song is not a new start. */
export function isResumed(state: HubDeps['state']): boolean {
	const r = roomOf(state).resumed;
	const p = state.playback;
	return !!r && r.id === p.currentEntryId && r.at === (p.startedAt ?? null);
}

/** How the song on stage was when it was skipped, for its Undo to put back: where it was (#4638), and whether it
 *  waited for its singer's Start (in its intro, or paused in it) or was paused, and by whom (#4677). */
export interface SkippedAs {
	positionSec: number;
	intro: boolean;
	paused: boolean;
	pausedBy: string | null;
	/** The key and guide the room had set it to (#5674), which its Undo keeps rather than the turn's own (#5743). */
	sound: Pick<PlaybackState, 'keyShift' | 'guideLevel' | 'bakedKey' | 'keyBy' | 'guideBy'>;
}

/** The song on stage as `SkippedAs`, read before the skip moves the stage on. A failure hold reads as playing, as its
 *  Undo always has. */
export function skippedAs(deps: HubDeps, positionSec: number): SkippedAs {
	const p = deps.state.playback;
	const intro = p.startedAt == null && !p.heldUntilMs;
	const sound = {
		keyShift: p.keyShift,
		guideLevel: p.guideLevel,
		bakedKey: p.bakedKey,
		keyBy: p.keyBy ?? null,
		guideBy: p.guideBy ?? null
	};
	return { positionSec, intro, paused: !intro && !p.isPlaying && !p.heldUntilMs, pausedBy: p.pausedBy ?? null, sound };
}

/** The song's known length in seconds; 0 when it has none (it is then never capped). */
export const endOf = (deps: HubDeps, e: QueueEntry | undefined): number =>
	deps.mediaById.get(e?.mediaId ?? '')?.durationSec ?? 0;

/** #6329: how far before the end a seek past it parks the song. At the end itself the TV's element has ended, and a
 *  Resume would play it from 0; from here it plays the last second and ends as any song does. */
const PARK_LEAD_SEC = 1;

/** Where a seek to `sec`'s end or past it parks the song. */
export const parkAt = (sec: number): number => Math.max(0, sec - PARK_LEAD_SEC);

/** Paused at the song's end, where a seek there leaves it (#4538). */
export function parkedAtEnd(deps: HubDeps): boolean {
	const p = deps.state.playback;
	const sec = endOf(
		deps,
		deps.state.entries.find((e) => e.id === p.currentEntryId)
	);
	return !p.isPlaying && sec > 0 && p.positionSec >= parkAt(sec);
}

/** The song on stage, and whether it is someone else's than the sender's. */
export function onStage(deps: HubDeps): { cur: QueueEntry | undefined; othersSong: boolean } {
	const cur = deps.state.entries.find((e) => e.id === deps.state.playback.currentEntryId);
	return { cur, othersSong: !!cur && cur.singerId !== deps.actorSingerId };
}

/** The wire op each engine command is, for the room control it asks for (contract/controls.ts). */
const OP_OF_CMD: Partial<Record<PlayerCommand['cmd'], ControlledOp>> = {
	play: 'play.resume',
	pause: 'play.pause',
	restart: 'play.restart',
	seek: 'play.seek',
	skip: 'play.skip',
	key: 'play.key',
	guide: 'play.guide'
};

/** The D-01 code a refused player command answers with; the old wire's sender hears `player:stale`/`player:locked`. */
export type PlayerRefusal = Extract<ErrorCode, 'stale' | 'not_yours' | 'locked' | 'room_ended'>;

/** The gate a player command passes before it changes anything: its refusal and what only its sender hears (nothing
 *  for `room_ended`), or null when it goes on. */
export function refusalOf(cmd: PlayerCommand, deps: HubDeps): { code: PlayerRefusal; tell: ServerEvent | null } | null {
	const { state } = deps;
	// The same rule as telemetry's stale `ended`, but REQUIRED rather than optional: a command for one song
	// naming a song that is no longer current (or naming none) does NOTHING, or the second of two skips takes the
	// next singer's turn, a late restart restarts their song, and a late key tap overwrites their On deck preset.
	// Only the sender hears about it.
	if (
		cmd.cmd !== 'play' &&
		cmd.cmd !== 'pause' &&
		cmd.cmd !== 'background' &&
		(typeof cmd.entryId !== 'string' || cmd.entryId !== state.playback.currentEntryId)
	)
		return { code: 'stale', tell: { type: 'player:stale', cmd: cmd.cmd } };
	// Under "Who can skip: the singer" (#1571) a skip is the singer's and the room host's (H-05 §5, #4930): anyone
	// else's does nothing, and only the sender hears why. An entry that does not resolve falls through to the no-ops.
	// A seek that skips the intro or a solo is a skip (#5676, DL-OWN-26): Who can skip and the Skip lock hold it.
	const { othersSong } = onStage(deps);
	// D-02: the control each command asks for, on someone else's song only (contract/controls.ts).
	const op = OP_OF_CMD[cmd.cmd];
	const control = op ? controlNeeded(op, { gap: cmd.cmd === 'seek' && !!cmd.gap, mine: !othersSong }) : null;
	const skips = control === 'skip' && (cmd.cmd === 'skip' || cmd.cmd === 'seek');
	if (skips && !othersMaySkip(deps.getSettings?.().room.whoCanSkip, !!deps.isHost?.()))
		return { code: 'not_yours', tell: { type: 'player:stale', cmd: cmd.cmd, singerOnly: true } };
	if (control && roomRefusal(deps, control)) return { code: 'locked', tell: { type: 'player:locked', cmd: cmd.cmd } };
	// The night is ending (D-23): a play or restart starts nothing, so it is refused, not acked with a notice (#4676).
	// End the night's Undo is what plays the song on.
	if ((cmd.cmd === 'play' || cmd.cmd === 'restart') && deps.stageHeld?.()) return { code: 'room_ended', tell: null };
	return null;
}
