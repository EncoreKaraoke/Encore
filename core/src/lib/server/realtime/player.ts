// Player commands: mutate authoritative playback state and broadcast playback:state.

import {
	clampKeyShift,
	isTvBackgroundStyle,
	clampGuideLevel,
	hasGuidingTrack,
	inLine,
	isPlayable,
	type PlayerCommand,
	type QueueEntry,
	type PlaybackState,
	type ServerEvent,
	SKIP_NOTICE_MS
} from '../../contract';
import { DEFAULT_ROOM_SETTINGS } from '../../contract/core/settings';
import { controlNeeded, othersMaySkip, type ControlledOp } from '../../contract/controls';
import { nextPlayable, upNextAfter, isEntryReady } from '../rotation';
import { entryResolves } from '../state/store';
import { QUEUE_CHANGED, orderingOf, roomRefusal, type HubDeps, type RoomRead } from './hub';
import type { TurnEnd } from '../nights/repository';
import type { ErrorCode } from '../../contract/errors';
import { sweepDuets, tellInviter } from './duet-expiry';
import { partnerNotReady, turnRole } from './duet-op';
import { HELD_SEC, REANCHOR_SEC } from './playhead-jump';
import { firstLineSec } from './lead-in';
import { playableMadeKey } from '../media/made-keys';
import { inIntro, roomOf, stageRead } from './stage-room';

/** The numbers the stage's timers check, and in stage-room.ts, its per-room state (the start confirm, the failure
 *  hold, the intro, the TV's playhead anchor) in a perApp slot. Both on globalThis because server.ts and the SvelteKit bundle each
 *  load their own copy of this module: a route's skip and a socket's read must see one hold and one intro (#2663), as
 *  night-end's state is (#2646). */
const STAGE_KEY = Symbol.for('encore.playerStage');
interface Stage {
	awaitCount: number;
	holdCount: number;
	introCount: number;
	endCount: number;
}
const stage = ((globalThis as Record<symbol, unknown>)[STAGE_KEY] ??= {
	awaitCount: 0,
	holdCount: 0,
	introCount: 0,
	endCount: 0
} satisfies Stage) as Stage;

/** Every stage timer runs through the room's `setTimer` (#5428), absent a plain `setTimeout`, and its work is one
 *  transaction, as a command's is (`atomically`). */
function later(deps: HubDeps, run: () => void, ms: number): void {
	const once = () => deps.state.atomically(run);
	if (deps.setTimer) deps.setTimer(ms, once);
	else setTimeout(once, ms);
}

/**
 * Fields a NEW song clears. PlaybackState is a long-lived singleton and setPlayback takes a Partial, so
 * a reset site that forgets ONE of these leaks the previous singer's transpose/background/guide into the
 * next turn — hence named ONCE here and spread at every reset site (a start spreads it through `songStart`). The two nullable fields reset
 * to null (INHERIT the room default), not a concrete value, or a room loses its guide every song.
 */
const EPHEMERAL_RESET = {
	positionSec: 0,
	keyShift: 0,
	background: null,
	guideLevel: null,
	// Null, not absent: setPlayback drops undefined. A Try again of the same entry must wait for the TV again.
	startedId: null,
	introUntil: null,
	heldUntilMs: null,
	startedAt: null,
	pausedBy: null,
	keyBy: null,
	guideBy: null,
	bakedKey: 0
} as const satisfies Partial<PlaybackState>;

/** What a song START writes: the reset, with the singer's on-deck preset IN PLACE of its key and guide, and the
 *  preset's made files when a worker made them (#4514). Every start site spreads THIS, never the bare reset, or a
 *  preset applies on one path and silently not on another. */
function songStart(entry: QueueEntry, deps: Pick<HubDeps, 'mediaById'>): Partial<PlaybackState> {
	const keyShift = entry.keyShift ?? 0;
	const bakedKey = playableMadeKey(deps.mediaById.get(entry.mediaId), keyShift)?.key ?? 0;
	return { ...EPHEMERAL_RESET, keyShift, guideLevel: entry.guideLevel ?? null, bakedKey };
}

/** #5645: the key a TV that can't shift live plays for the stage song at `playback.keyShift`: its made file, the
 *  original at 0, else the key it plays now until a worker has made the new one. */
function heardKey(deps: Pick<HubDeps, 'state' | 'mediaById'>, mediaId: string): number {
	const { keyShift, bakedKey = 0 } = deps.state.playback;
	if (keyShift === 0) return 0;
	return playableMadeKey(deps.mediaById.get(mediaId), keyShift)?.key ?? bakedKey;
}

/** #5645: a key just made for the stage song, on a TV that can't shift live: the TV swaps to it where the song is.
 *  Returns whether the key the room hears moved. */
export function landMadeKey(deps: HubDeps, mediaId: string): boolean {
	const { state } = deps;
	const cur = state.entries.find((e) => e.id === state.playback.currentEntryId);
	if (!cur || cur.mediaId !== mediaId || deps.tvCanKey?.() !== false) return false;
	const bakedKey = heardKey(deps, mediaId);
	if (bakedKey === (state.playback.bakedKey ?? 0)) return false;
	state.setPlayback({ bakedKey });
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	emitNowPlaying(deps);
	return true;
}

/** For a mutation no client command produced (skip/advance/play): without it, clients keep a skipped
 *  song `queued` until an unrelated resync corrects it. One publisher, one broadcast SHAPE. */
export function publishQueue(deps: HubDeps): void {
	deps.publish(QUEUE_CHANGED);
}

/** Both fields are PROJECTIONS of authoritative state, and every caller MUST derive them here rather
 *  than at its own seam, or a resync serves one client a stale projection. Mirrors syncEvent. */
export function nowPlayingEvent(deps: HubDeps): Extract<ServerEvent, { type: 'nowplaying:changed' }> {
	const cur = deps.state.entries.find((e) => e.id === deps.state.playback.currentEntryId) ?? null;
	const upNext = upNextAfter(cur?.id ?? null, deps.state.entries, deps.mediaById, orderingOf(deps));
	return { type: 'nowplaying:changed', current: cur, upNext };
}

/** Emit nowplaying:changed with the current entry + the soonest-ready upNext (drives TV preload). */
export function emitNowPlaying(deps: HubDeps): void {
	// Every song change and line change passes here, so an invite whose turn just reached On deck ends now (D-07).
	sweepDuets(deps);
	const evt = nowPlayingEvent(deps);
	// Play tracking hooks in HERE because every playback transition funnels through this one emit; the
	// tracker dedupes, since a finishing process also re-emits without a change.
	deps.onNowPlaying?.(evt.current ? { id: evt.current.id, mediaId: evt.current.mediaId } : null);
	deps.publish(evt);
	awaitStart(deps);
	watchEnd(deps);
}

/** #4597: a song ends on the TV's `ended`, and with no TV to send it (none paired yet, or one that dropped mid-song)
 *  on the room's own clock: once its playhead has run past the song's length plus this grace, with no TV frame for
 *  as long, the turn ends as if the TV said so. With no TV connected nobody can play it late, so the grace is short. */
export const END_GRACE_NO_TV_MS = 2_000;
/** A connected TV gone quiet gets as long as the start confirm gives one (`START_CONFIRM_MS`): past its own stall
 *  verdict (`STALL_FAIL_MS`, 8 s, after a reload at 4 s), which ends a stuck song first. A TV still reporting is never
 *  cut, however far behind the listed length it plays. */
export const END_GRACE_MS = 20_000;
/** How often the watch looks. */
export const END_CHECK_MS = 1_000;

/** Keeps one watch per room running while a song is on stage; a watch already running is left alone. */
function watchEnd(deps: HubDeps): void {
	const { state } = deps;
	const id = state.playback.currentEntryId;
	if (!id || roomOf(state).endWatch) return;
	const n = ++stage.endCount;
	roomOf(state).endWatch = { id, n, pos: state.playback.positionSec, runMs: 0, quietMs: 0 };
	const tick = (): void => {
		const w = roomOf(state).endWatch;
		if (w?.n !== n) return;
		const p = state.playback;
		if (!p.currentEntryId) return void delete roomOf(state).endWatch;
		// A new song, or the playhead moved by a seek or restart: the room's clock runs from there.
		if (p.currentEntryId !== w.id) Object.assign(w, { id: p.currentEntryId, pos: p.positionSec, runMs: 0, quietMs: 0 });
		else if (p.positionSec !== w.pos) Object.assign(w, { pos: p.positionSec, runMs: 0 });
		if (p.isPlaying) w.runMs += END_CHECK_MS;
		w.quietMs += END_CHECK_MS;
		later(deps, tick, END_CHECK_MS);
		// shortcut: a song with no known length never ends on this clock; one needs its length from the file then.
		const sec = deps.mediaById.get(state.entries.find((e) => e.id === w.id)?.mediaId ?? '')?.durationSec ?? 0;
		const grace = deps.tvConnected?.() === false ? END_GRACE_NO_TV_MS : END_GRACE_MS;
		if (!p.isPlaying || !(sec > 0) || w.quietMs < grace || w.pos + w.runMs / 1000 < sec + grace / 1000) return;
		advance(deps, 'finished');
		deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
		emitNowPlaying(deps);
	};
	later(deps, tick, END_CHECK_MS);
}

/** A TV frame for the song on stage: the TV is playing it, and its report is the room's playhead. */
function heardTv(deps: HubDeps, entryId: string): void {
	const w = roomOf(deps.state).endWatch;
	if (w?.id === entryId) Object.assign(w, { pos: deps.state.playback.positionSec, runMs: 0, quietMs: 0 });
}

/** A Restart or a seek moved the playhead: the room's clock runs from there, even to the place it already held (a
 *  Restart at 0 with no TV report). Not a TV signal, so the quiet time stands. Not on `headRev`, which a pause and a
 *  play move too, and the time played before a pause would go. */
function movedPlayhead(deps: HubDeps): void {
	const w = roomOf(deps.state).endWatch;
	if (w?.id === deps.state.playback.currentEntryId)
		Object.assign(w, { pos: deps.state.playback.positionSec, runMs: 0 });
}

/** How long a playing song waits for the TV's first frame before phones are told anyway: past the intro card and the
 *  TV's own stall verdict on a dead file, so only a TV that went silent reaches it. */
export const START_CONFIRM_MS = 20_000;

/** Arms the fallback for the song now playing, once per start; with no TV connected there is nothing to wait for. */
function awaitStart(deps: HubDeps): void {
	const { state } = deps;
	const { currentEntryId: id, isPlaying, startedId } = state.playback;
	if (!id || startedId === id) return void delete roomOf(state).awaiting;
	if (!isPlaying || roomOf(state).awaiting?.id === id) return;
	if (deps.tvConnected?.() === false) return void confirmStart(deps, id);
	const n = ++stage.awaitCount;
	roomOf(state).awaiting = { id, n };
	later(deps, () => void (roomOf(state).awaiting?.n === n && confirmStart(deps, id)), START_CONFIRM_MS);
}

/** The song `id` really started (the TV played it, or the fallback ran out): phones may now say "You're up". True
 *  if the room was told. */
function confirmStart(deps: HubDeps, id: string): boolean {
	const { state } = deps;
	delete roomOf(state).awaiting;
	const p = state.playback;
	if (p.currentEntryId !== id || !p.isPlaying || p.startedId === id) return false;
	state.setPlayback({ startedId: id });
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	return true;
}

/** Flip to `playing`, stamp the singer sang, THEN re-derive ordering: least-recently-sung reads the
 *  stamp as an input, so stamping after the reseq leaves the starting singer at their own front.
 *  Callers still publish — each of the three sites publishes a different combination. */
function beginSinging(deps: HubDeps, entry: QueueEntry): void {
	// An unanswered invite goes on stage with the turn: its intro may still bring the partner in (`endInvite`).
	deps.state.applyQueueOp({ op: 'status', id: entry.id, status: 'playing' });
	deps.onSang?.(entry.singerId);
	deps.state.reorder();
}

/** The song `id` really starts (its Start, its countdown, or no intro at all): an invite still unanswered ends now, its
 *  inviter hears so (never a silent drop), and the turn plays solo (#5332 nit 16). Every first start of a song calls it. */
function endInvite(deps: HubDeps, id: string | null): void {
	const entry = deps.state.entries.find((e) => e.id === id);
	if (entry?.duet?.state !== 'invited') return;
	tellInviter(deps, entry, nowMs(deps));
	deps.state.applyQueueOp({ op: 'duet.expire', id: entry.id });
	publishQueue(deps);
}

/**
 * "currentEntryId does not resolve" covers null (never started) and DANGLING (a client remove/status
 * pruned the playing entry without touching playback). Idle + playable → start it. Idle + dangling +
 * nothing playable → CLEAR the dangling id, or auto-start stays gated forever.
 */
/** The turn that would start now: none while End the night's Undo is open (D-23), so nothing new starts then, nor while
 *  the TV shows a between-songs card (#5264): the hub starts it when the last card ends. Nor while boot re-encodes its
 *  song's stems (#5509): the pass starts it when that song is done. */
function nextToStart(deps: HubDeps): QueueEntry | null {
	if (deps.stageHeld?.()) return null;
	const next = nextPlayable(deps.state.entries, deps.mediaById, orderingOf(deps)).next ?? null;
	return next && (deps.cardsDue?.() || deps.stemsBusy?.(next.mediaId)) ? null : next;
}

export function reconcileOnReady(deps: HubDeps): void {
	const { state } = deps;
	// `entryResolves` (state/store.ts) is the single source of truth for "does currentEntryId name a live
	// entry?". Every branch below falls through to emitNowPlaying at the tail.
	// Single-sourced there because this removed server.ts's duplicate copy of the same check, so callers
	// now call this function unconditionally rather than pre-deciding.
	const currentResolves = entryResolves(state.entries, state.playback.currentEntryId);
	if (!currentResolves) {
		const next = nextToStart(deps);
		if (next) {
			beginSinging(deps, next);
			// A partial reset leaks the previous singer's settings into a song that started while idle.
			state.setPlayback({ ...songStart(next, deps), currentEntryId: next.id, isPlaying: true });
			beginIntro(deps, next);
			publishQueue(deps); // the entry left `queued` — tell clients now, not on the next resync
			deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
		} else if (state.playback.currentEntryId !== null) {
			// Dangling id, nothing playable: settle to genuinely idle so the auto-start gates unstick.
			state.setPlayback({ ...EPHEMERAL_RESET, currentEntryId: null, isPlaying: false });
			publishQueue(deps);
			deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
		}
	} else resumeWait(deps);
	emitNowPlaying(deps);
}

/** After a restart: the wait the song on stage was in when core went down (its intro, or a failed song's hold) runs on
 *  for what is left of it, so the song still starts by itself (#4087). Only the timers were lost; the wait was saved.
 *  A song already playing waits again for the TV's start, which `startedId` (memory only) no longer holds, so its
 *  "You're up" still comes: at once with no TV, else on the TV's frame or the fallback (#4147).
 *  Called once at boot (`bind`), on a TV's hello and from `reconcileOnReady`; a wait already armed is left alone. */
export function resumeWait(deps: HubDeps): void {
	const { state } = deps;
	const { currentEntryId: id, isPlaying, introUntil, heldUntilMs } = state.playback;
	if (!id) return;
	watchEnd(deps);
	if (isPlaying) return awaitStart(deps);
	const left = (until: number) => Math.max(0, until - nowMs(deps));
	if (introUntil && !inIntro(deps, id)) armIntro(deps, id, left(introUntil));
	else if (heldUntilMs && !roomOf(state).heldForNotice) {
		const n = ++stage.holdCount;
		// shortcut: the failed turn is not saved, so a swap to a ready song (playSwapped) plays after this one instead.
		roomOf(state).heldForNotice = { id, hold: n, failedId: '' };
		later(deps, () => fallBack(deps, n), left(heldUntilMs));
	}
}

/**
 * The song that starts after a FAILED one waits for the TV's Couldn't play band (`fail.tv`, T-06) to clear: the room is
 * told whose song did not play, then the next singer's card and song start together. A hold, not a pause: the song
 * reads `paused` with `heldUntilMs` set, so the TV's watchdog does not count it and T-06 shows Couldn't play, not
 * Paused (#5231). Keyed on the ROOM's state so two rooms never share one. Lifted by the TV's `resume` telemetry, or by
 * anyone's play/pause/skip, which outranks it.
 */
/* `stage.holdCount` numbers every hold, so a fallback timer only ever starts the hold that armed it. Keyed by entry it
 * could not: Try again lets the SAME entry be held twice inside one fallback window, and the first timer would start
 * the second early. */
/** Past the notice, how long the server waits for the TV's `resume` before starting the song itself: a TV that lost
 *  the frame (a reload, a socket drop) must not leave the room paused for good. A released hold leaves its timer to find
 *  nothing held. A TV that reconnects INSIDE the hold shows its "Now singing" card silent until this fires (at most
 *  ~2 s), because only the TV that raised the notice sends `resume`. */
export const HOLD_FALLBACK_MS = SKIP_NOTICE_MS + 2000;

/** The held song starts: by the TV's `resume`, or by the fallback. Only the song that was held, only once. */
function startHeld(deps: HubDeps, id: string): void {
	const { state } = deps;
	if (roomOf(state).heldForNotice?.id !== id || state.playback.currentEntryId !== id) return;
	// The night is ending (D-23): the TV's resume after a failure, and the fallback, start nothing.
	if (deps.stageHeld?.()) return;
	delete roomOf(state).heldForNotice;
	delete roomOf(state).fallbackDue;
	state.setPlayback(playing(deps));
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	awaitStart(deps);
}

/** The fallback's own rule: start the held song only where a TV can play it. Absent `tvConnected` reads as one. */
function fallBack(deps: HubDeps, hold: number): void {
	const held = roomOf(deps.state).heldForNotice;
	if (held?.hold !== hold || deps.state.playback.currentEntryId !== held.id) return;
	// The night is ending (D-23): as the intro's countdown does, look again each second, so an Undo of End the night
	// still starts the held song (#3887); a closed night leaves no hold, and that ends the wait.
	if (deps.stageHeld?.()) return later(deps, () => fallBack(deps, hold), INTRO_RECHECK_MS);
	if (deps.tvConnected?.() === false) roomOf(deps.state).fallbackDue = true;
	else startHeld(deps, held.id);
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
const nowMs = (deps: HubDeps) => deps.now?.() ?? Date.now();

/** In its intro, or paused there and not started since (#4641): a Resume now is D-37's Start. */
export function awaitsStart(deps: Pick<RoomRead, 'state'>, id: string): boolean {
	const { playback } = deps.state;
	if (inIntro(deps, id)) return true;
	return stageRead(deps.state).pausedIntro === id && playback.currentEntryId === id && playback.startedAt === null;
}

/** Does a phone of the song `id`'s singers show its Start? */
function startShown(deps: Pick<HubDeps, 'state' | 'showsStart'>, id: string): boolean {
	const entry = deps.state.entries.find((e) => e.id === id);
	return !!entry && !!deps.showsStart?.([entry.singerId, ...(entry.partnerId ? [entry.partnerId] : [])]);
}

/** #5161: how long the TV calls a singer who has no Start to tap (away, or no phone showing it): the room's
 *  `callWaitSec`. 0 turns the call off. */
function callMs(deps: HubDeps): number {
	return (deps.getSettings?.().room.callWaitSec ?? DEFAULT_ROOM_SETTINGS.callWaitSec) * 1000;
}

/** Right after a song becomes the one on stage: its intro when a phone of its singers shows Start; a call of
 *  `callWaitSec` when none does but the TV shows intros and someone waits behind; else it plays now. With no TV it
 *  waits in its intro either way (#5513), with no count when no phone shows Start. The caller publishes. */
function beginIntro(deps: HubDeps, entry: QueueEntry): void {
	const { state } = deps;
	delete roomOf(state).introFor;
	if (!state.playback.isPlaying) return;
	const singers = [entry.singerId, ...(entry.partnerId ? [entry.partnerId] : [])];
	const start = startShown(deps, entry.id);
	const away = singers.every((id) => deps.singerAway?.(id));
	// A call only where it applies; a room song or the last turn keeps the old rule, away or not.
	const wait = callMs(deps);
	const call = wait > 0 && (!start || away) && callsFor(deps, entry);
	if (!call && !start && deps.tvConnected?.() !== false) {
		state.setPlayback({ startedAt: nowMs(deps) });
		return endInvite(deps, entry.id);
	}
	// The lead-in rides the Start countdown only: a call waits for the singer, so the song never plays under it.
	const lead = call ? null : leadInSec(deps, entry);
	if (lead !== null) return startLeadIn(deps, entry, lead);
	const ms = call ? wait : start ? introMs(deps) : 0;
	state.setPlayback({ isPlaying: false, introUntil: nowMs(deps) + ms });
	armIntro(deps, entry.id, ms, call);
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
function leadInSec(deps: HubDeps, entry: QueueEntry): number | null {
	if ((deps.getSettings?.().room.autoStartSec ?? 0) <= 0) return null;
	if (deps.stageHeld?.() || deps.tvConnected?.() === false || partnerNotReady(deps, entry.id)) return null;
	const sec = firstLineSec(deps.mediaById.get(entry.mediaId));
	return sec !== null && sec >= LEAD_IN_MIN_SEC ? sec : null;
}

/** The lead-in path: the song plays from now, as a Start would, and T-03 stays up over its lead-in until 2 s before the
 *  first sung line, when a broadcast hands the stage to T-04 on the same clock (no new `playback`). */
function startLeadIn(deps: HubDeps, entry: QueueEntry, sec: number): void {
	const { state } = deps;
	const at = nowMs(deps);
	state.setPlayback({ isPlaying: true, introUntil: null, startedAt: at, positionSec: 0 });
	endInvite(deps, entry.id);
	const until = at + (sec - LEAD_IN_HANDOVER_SEC) * 1000;
	roomOf(state).leadIn = { id: entry.id, until, headRev: state.headRev };
	later(
		deps,
		() => {
			if (leadInEndsAt(deps) !== until) return;
			delete roomOf(state).leadIn;
			deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
		},
		until - at
	);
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
function callsFor(deps: HubDeps, entry: QueueEntry): boolean {
	if (entry.forRoom || !deps.tvShowsIntro?.()) return false;
	const own = (e: QueueEntry) => e.id === entry.id;
	return nextPlayable(deps.state.entries, deps.mediaById, orderingOf(deps), own).next != null;
}

/** The intro's countdown for the song `id` on stage: in `ms` the server starts it, unless its Start came first. */
function armIntro(deps: HubDeps, id: string, ms: number, call = false): void {
	const { state } = deps;
	const n = ++stage.introCount;
	roomOf(state).introFor = { id, n, ...(call && { call: true as const }) };
	const live = () => roomOf(state).introFor?.n === n && inIntro(deps, id);
	const start = (): void => {
		if (!live()) return;
		// The night is ending (D-23): the countdown starts nothing. The song waits in its intro, looked at again each
		// second, so an Undo of End the night still lets it start, and a closed night (no intro left) ends the wait.
		if (deps.stageHeld?.()) return later(deps, start, INTRO_RECHECK_MS);
		// #4683, #5513: with no TV the room would hear nothing, so the turn holds in its intro until a TV is back, and
		// then counts down again (or plays, when no phone shows its Start); a skip or the singer's own Start still ends
		// the wait.
		if (deps.tvConnected?.() === false) return later(deps, tvWait, INTRO_RECHECK_MS);
		leaveIntro(deps);
		deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
		emitNowPlaying(deps);
	};
	const tvWait = (): void => {
		if (!live()) return;
		if (deps.tvConnected?.() === false) return later(deps, tvWait, INTRO_RECHECK_MS);
		if (!startShown(deps, id)) return start();
		recount();
	};
	const recount = (): void => {
		const again = introMs(deps);
		state.setPlayback({ introUntil: nowMs(deps) + again });
		deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
		armIntro(deps, id, again);
	};
	// G-24 "Partner not ready": that phone shows no count, so nothing starts by itself (#5162). The duet waits; the
	// partner's return, or the lead's Sing it solo (`duet-op.ts`), runs the countdown again. After one more "tap only"
	// countdown the song starts anyway, so a phone left awake in a pocket never stalls the room. `introUntil` keeps its
	// passed time meanwhile: no screen shows a count on that plate.
	const partnerWait = (until: number): void => {
		if (!live()) return;
		if (partnerNotReady(deps, id) && nowMs(deps) < until)
			return later(deps, () => partnerWait(until), INTRO_RECHECK_MS);
		if (partnerNotReady(deps, id)) return start();
		recount();
	};
	const countdownEnds = (): void => {
		if (!live()) return;
		if (deps.stageHeld?.()) return later(deps, countdownEnds, INTRO_RECHECK_MS);
		if (!partnerNotReady(deps, id)) return start();
		const until = nowMs(deps) + TAP_ONLY_START_SEC * 1000;
		later(deps, () => partnerWait(until), INTRO_RECHECK_MS);
	};
	later(deps, countdownEnds, ms);
}

/** The intro's countdown: the room's `autoStartSec`, or the longest one when it says "tap only". */
function introMs(deps: HubDeps): number {
	const sec = deps.getSettings?.().room.autoStartSec ?? 0;
	return (sec > 0 ? sec : TAP_ONLY_START_SEC) * 1000;
}

/** How often an intro held by an ending night looks again. */
const INTRO_RECHECK_MS = 1000;

/** #4641: a pause took the song on stage out of its intro, and it has not started since. Read once: any transport
 *  command forgets it. shortcut: memory only, so after a core restart that Resume plays the song, as before #4641. */
function takePausedIntro(deps: HubDeps): QueueEntry | null {
	const { state } = deps;
	const id = roomOf(state).pausedIntro;
	delete roomOf(state).pausedIntro;
	if (!id || id !== state.playback.currentEntryId || state.playback.startedAt !== null) return null;
	return state.entries.find((e) => e.id === id) ?? null;
}

/** The song on stage back in its intro, at `positionSec` (a Restart's 0, a Resume's seek kept), so its singer still
 *  starts it (#4641). */
function reIntro(deps: HubDeps, entry: QueueEntry, positionSec = 0): void {
	deps.state.setPlayback({ positionSec, isPlaying: true, pausedBy: null, startedAt: null });
	beginIntro(deps, entry);
}

/** The intro ends: the song plays from now. */
function leaveIntro(deps: HubDeps): void {
	delete roomOf(deps.state).introFor;
	deps.state.setPlayback({ isPlaying: true, introUntil: null, startedAt: nowMs(deps) });
	endInvite(deps, deps.state.playback.currentEntryId);
}

/** What a start of the song ALREADY on stage writes (a failure hold's release, a play or restart after a pause):
 *  playing, with `startedAt` stamped now unless this song already had one. A new song (Pick another, an Undo of a
 *  skip) stamps now itself: this reads the state before the new song's reset lands. A song with no `startedAt` yet (a
 *  held one, a pause in its intro) starts for the first time here, so its unanswered invite ends (`endInvite`). */
function playing(deps: HubDeps): Partial<PlaybackState> {
	const { startedAt: was, currentEntryId } = deps.state.playback;
	if (was == null) endInvite(deps, currentEntryId);
	// No wait left either: a start before a restart's wait was resumed still clears the saved one.
	const startedAt = was ?? nowMs(deps);
	return { isPlaying: true, startedAt, pausedBy: null, introUntil: null, heldUntilMs: null };
}

/** Ends an intro some other way (a pause, a skip, a restart): nothing is waiting any more. */
function dropIntro(deps: HubDeps): void {
	if (!roomOf(deps.state).introFor && !deps.state.playback.introUntil) return;
	delete roomOf(deps.state).introFor;
	deps.state.setPlayback({ introUntil: null });
}

/** D-37 "Move us later": the turn in its intro goes back one place, behind the next waiting turn that can play, and
 *  that turn's intro begins. Returns the turn let through, or null (stale) with nobody to let through; the caller has
 *  checked who may send it. */
export function introLater(deps: HubDeps, id: string): string | null {
	const { state } = deps;
	if (!inIntro(deps, id)) return null;
	// #5340: behind someone else's turn; letting the same singers' next one through lets nobody go first.
	const moved = state.entries.find((e) => e.id === id);
	const singers = [moved?.singerId, moved?.duet?.state === 'joined' ? moved.partnerId : undefined];
	const own = (e: QueueEntry) => singers.some((s) => !!s && turnRole(e, s) !== null);
	const { next } = nextPlayable(state.entries, deps.mediaById, orderingOf(deps), own);
	if (!next || deps.stemsBusy?.(next.mediaId)) return null;
	delete roomOf(state).introFor;
	state.applyQueueOp({ op: 'status', id, status: 'queued' });
	const line = (state.entries as QueueEntry[]).filter(inLine).sort((a, b) => a.rotationSeq - b.rotationSeq);
	state.applyQueueOp({ op: 'line.move', id, toIdx: line.findIndex((e) => e.id === next.id) }, { heldId: null });
	beginSinging(deps, next);
	state.setPlayback({ ...songStart(next, deps), currentEntryId: next.id, isPlaying: true });
	beginIntro(deps, next);
	publishQueue(deps);
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	emitNowPlaying(deps);
	return next.id;
}

/** The Undo of "Move us later": while the turn let through is still in its intro, it goes back to the front of the
 *  line and the moved turn back on stage, in its intro again. False when that moment has passed. shortcut: the let-
 *  through singer keeps the `lastSungAt` stamp its intro wrote, as `advance` notes. */
export function introBack(deps: HubDeps, movedId: string, letThroughId: string): boolean {
	const { state } = deps;
	const moved = state.entries.find((e) => e.id === movedId);
	if (!inIntro(deps, letThroughId) || !moved || !inLine(moved)) return false;
	delete roomOf(state).introFor;
	state.applyQueueOp({ op: 'status', id: letThroughId, status: 'queued' });
	state.applyQueueOp({ op: 'line.move', id: letThroughId, toIdx: 0 }, { heldId: null });
	beginSinging(deps, moved);
	state.setPlayback({ ...songStart(moved, deps), currentEntryId: moved.id, isPlaying: true });
	beginIntro(deps, moved);
	publishQueue(deps);
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	emitNowPlaying(deps);
	return true;
}

/** A TV said hello. If the hold outlived its fallback with no TV to play it, this TV is the one: start it now. */
export function onTvHello(deps: HubDeps): void {
	resumeWait(deps);
	const { heldForNotice: held, fallbackDue } = roomOf(deps.state);
	if (held && fallbackDue) startHeld(deps, held.id);
}

/** D-11: the failed turn's singer swapped to a ready song while the room is still held for that failure's notice. The
 *  turn is still the one on stage, so its new song plays at once, and the held song, not started yet, goes back to the
 *  line in its own place. A Try again does not come here: it plays after the held song, as before.
 *  shortcut: the stage is held for the notice (`HOLD_FALLBACK_MS`), not the On-deck window D-11 names; and the held
 *  singer keeps the `lastSungAt` stamp their start wrote, as `advance` notes. */
export function playSwapped(deps: HubDeps, id: string): void {
	const { state } = deps;
	const held = roomOf(state).heldForNotice;
	const turn = state.entries.find((e) => e.id === id);
	if (held?.failedId !== id || turn?.status !== 'queued' || !isEntryReady(turn, deps.mediaById)) return;
	delete roomOf(state).heldForNotice;
	delete roomOf(state).fallbackDue;
	if (state.playback.currentEntryId === held.id) state.applyQueueOp({ op: 'status', id: held.id, status: 'queued' });
	beginSinging(deps, turn);
	state.setPlayback({ ...songStart(turn, deps), currentEntryId: turn.id, isPlaying: true, startedAt: nowMs(deps) });
	endInvite(deps, turn.id);
	publishQueue(deps);
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
}

/** Advance to the next playable entry (held-slot aware). Returns the new current (or null). A FAILED song is not
 *  sung: its entry goes `picking` in the slot it already holds, and `nextPlayable` skips it from there. */
function advance(deps: HubDeps, outcome: TurnEnd): QueueEntry | null {
	const { state } = deps;
	const cur = state.playback.currentEntryId;
	const ended = state.entries.find((e) => e.id === cur);
	const own = roomOf(state).ownSound;
	const endedWith =
		own && own.id === cur
			? { keyShift: own.keyShift, guideLevel: own.guideLevel }
			: { keyShift: state.playback.keyShift, guideLevel: state.playback.guideLevel };
	delete roomOf(state).ownSound;
	// shortcut: the failed singer keeps the `lastSungAt` stamp their start wrote, so under least-recently-sung their
	// NEXT add lands as if they had sung; un-stamp it if a room on that order reports it.
	if (cur)
		state.applyQueueOp(
			outcome === 'failed' ? { op: 'play-failed', id: cur } : { op: 'status', id: cur, status: 'done' }
		);
	if (cur) deps.songEnded?.();
	const next = nextToStart(deps);
	if (next) beginSinging(deps, next);
	const hold = outcome === 'failed' && !!next;
	delete roomOf(state).heldForNotice;
	delete roomOf(state).fallbackDue;
	if (hold) {
		const n = ++stage.holdCount;
		roomOf(state).heldForNotice = { id: next.id, hold: n, failedId: cur! };
		later(deps, () => fallBack(deps, n), HOLD_FALLBACK_MS);
	}
	state.setPlayback({
		...(next ? songStart(next, deps) : EPHEMERAL_RESET),
		currentEntryId: next?.id ?? null,
		isPlaying: !!next && !hold,
		heldUntilMs: hold ? nowMs(deps) + HOLD_FALLBACK_MS : null
	});
	// A song held for a failure's notice is not in an intro: the notice is its wait (beginIntro reads `isPlaying`).
	delete roomOf(state).introFor;
	if (next && !hold) beginIntro(deps, next);
	// Only when something ACTUALLY changed — an unchanged snapshot just makes clients redo work.
	if (cur || next) publishQueue(deps);
	if (ended) deps.onTurnEnded?.(ended, outcome, endedWith);
	return next ?? null;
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

/** Undo of a skip (D-38, R3-01): the skipped turn, from the row kept when it was skipped, back on stage as it was
 *  (`SkippedAs`): in its intro again from 0, paused where it was, or playing from there. The turn that started after it
 *  goes back to the front of the waiting line with its singer and prefs. shortcut: the night log keeps the skip, and the
 *  successor keeps the `lastSungAt` stamp its start wrote. */
export function unskip(deps: HubDeps, skipped: QueueEntry, successorId: string | null, was: SkippedAs): void {
	const { state } = deps;
	delete roomOf(state).heldForNotice;
	delete roomOf(state).fallbackDue;
	state.applyQueueOp({ op: 'line.add', entry: { ...skipped, status: 'queued' } }, { heldId: null });
	if (successorId && state.entries.some((e) => e.id === successorId)) {
		state.applyQueueOp({ op: 'status', id: successorId, status: 'queued' });
		state.applyQueueOp({ op: 'line.move', id: successorId, toIdx: 0 }, { heldId: null });
	}
	state.applyQueueOp({ op: 'status', id: skipped.id, status: 'playing' });
	delete roomOf(state).introFor;
	delete roomOf(state).pausedIntro;
	const back = { ...songStart(skipped, deps), ...was.sound, currentEntryId: skipped.id };
	if (was.intro) {
		// Its singer hadn't started it: the intro again, as `beginIntro` gives any song that becomes the one on stage.
		state.setPlayback({ ...back, isPlaying: true });
		beginIntro(deps, skipped);
	} else {
		const { positionSec, paused, pausedBy } = was;
		state.setPlayback({
			...back,
			positionSec,
			isPlaying: !paused,
			pausedBy: paused ? pausedBy : null,
			startedAt: nowMs(deps)
		});
		// A failure hold's Undo reads as playing: that song starts here, so its invite ends as any start's does.
		endInvite(deps, skipped.id);
	}
	roomOf(state).resumed = { id: skipped.id, at: state.playback.startedAt ?? null };
	publishQueue(deps);
	deps.publish({ type: 'playback:state', state: state.playback, rev: state.rev });
	emitNowPlaying(deps);
}

/** The song on stage ends, with no room control asked; the room is told. A leave ends it as skipped; End the night's
 *  close (D-23) as `cut`, never sung (#5357). */
export function endStage(deps: HubDeps, outcome: Extract<TurnEnd, 'skipped' | 'cut'> = 'skipped'): void {
	if (!deps.state.playback.currentEntryId) return;
	delete roomOf(deps.state).heldForNotice;
	advance(deps, outcome);
	deps.publish({ type: 'playback:state', state: deps.state.playback, rev: deps.state.rev });
	emitNowPlaying(deps);
}

/** The song's known length in seconds; 0 when it has none (it is then never capped). */
const endOf = (deps: HubDeps, e: QueueEntry | undefined): number =>
	deps.mediaById.get(e?.mediaId ?? '')?.durationSec ?? 0;

/** Paused at the song's end, where a seek there leaves it (#4538). */
function parkedAtEnd(deps: HubDeps): boolean {
	const p = deps.state.playback;
	const sec = endOf(
		deps,
		deps.state.entries.find((e) => e.id === p.currentEntryId)
	);
	return !p.isPlaying && sec > 0 && p.positionSec >= sec;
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

/** The D-01 code a refused player command answers with; the old wire's sender hears `player:stale`/`player:locked`. */
type PlayerRefusal = Extract<ErrorCode, 'stale' | 'not_yours' | 'locked' | 'room_ended'>;

export function handlePlayerCommand(
	cmd: PlayerCommand,
	deps: HubDeps,
	sendToOrigin?: (e: ServerEvent) => void
): PlayerRefusal | null {
	// A malformed frame must be dropped here, not dereferenced — same invariant as the queue path.
	if (!cmd || typeof cmd !== 'object' || typeof cmd.cmd !== 'string') return null;
	const { state } = deps;
	// The same rule as telemetry's stale `ended` below, but REQUIRED rather than optional: a command for one song
	// naming a song that is no longer current (or naming none) does NOTHING, or the second of two skips takes the
	// next singer's turn, a late restart restarts their song, and a late key tap overwrites their On deck preset.
	// Only the sender hears about it.
	if (
		cmd.cmd !== 'play' &&
		cmd.cmd !== 'pause' &&
		cmd.cmd !== 'background' &&
		(typeof cmd.entryId !== 'string' || cmd.entryId !== state.playback.currentEntryId)
	) {
		sendToOrigin?.({ type: 'player:stale', cmd: cmd.cmd });
		return 'stale';
	}
	// Under "Who can skip: the singer" (#1571) a skip is the singer's and the room host's (H-05 §5, #4930): anyone
	// else's does nothing, and only the sender hears why. An entry that does not resolve falls through to the no-ops.
	// A seek that skips the intro or a solo is a skip (#5676, DL-OWN-26): Who can skip and the Skip lock hold it.
	const cur = state.entries.find((e) => e.id === state.playback.currentEntryId);
	const othersSong = !!cur && cur.singerId !== deps.actorSingerId;
	// D-02: the control each command asks for, on someone else's song only (contract/controls.ts).
	const op = OP_OF_CMD[cmd.cmd];
	const control = op ? controlNeeded(op, { gap: cmd.cmd === 'seek' && !!cmd.gap, mine: !othersSong }) : null;
	const skips = control === 'skip' && (cmd.cmd === 'skip' || cmd.cmd === 'seek');
	if (skips && !othersMaySkip(deps.getSettings?.().room.whoCanSkip, !!deps.isHost?.())) {
		sendToOrigin?.({ type: 'player:stale', cmd: cmd.cmd, singerOnly: true });
		return 'not_yours';
	}
	if (control && roomRefusal(deps, control)) {
		sendToOrigin?.({ type: 'player:locked', cmd: cmd.cmd });
		return 'locked';
	}
	// The night is ending (D-23): a play or restart starts nothing, so it is refused, not acked with a notice (#4676).
	// End the night's Undo is what plays the song on.
	if ((cmd.cmd === 'play' || cmd.cmd === 'restart') && deps.stageHeld?.()) return 'room_ended';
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
			// #4538: a seek to the end or past it parks the song there, paused, so the TV's `ended` can't move the line on:
			// that would be a skip without Who can skip.
			if (Number.isFinite(cmd.positionSec)) {
				const sec = endOf(deps, cur);
				const to = Math.max(0, cmd.positionSec);
				if (sec > 0 && to >= sec)
					state.setPlayback({
						positionSec: sec,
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
