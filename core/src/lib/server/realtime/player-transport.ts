// The player's transport: which song is on stage and when it starts and ends. Its end watch, start confirm, failure
// hold, intro and lead-in call each other (an end advances, an advance begins an intro, an intro watches the end), so
// they stay in this one file. The commands that drive it are player.ts.

import { SKIP_NOTICE_MS, inLine, type QueueEntry } from '../../contract';
import { nextPlayable, isEntryReady } from '../rotation';
import { entryResolves } from '../state/store';
import type { HubDeps } from './hub';
import { orderingOf } from './queue-refusals';
import type { TurnEnd } from '../nights/repository';
import { sweepDuets } from './duet-expiry';
import { partnerNotReady, turnRole } from './duet-op';
import { inIntro, roomOf } from './stage-room';
import {
	callMs,
	callsFor,
	heardKey,
	introMs,
	LEAD_IN_HANDOVER_SEC,
	leadInEndsAt,
	leadInSec,
	nextToStart,
	nowMs,
	startShown,
	TAP_ONLY_START_SEC,
	type SkippedAs
} from './player-decide';
import {
	beginSinging,
	confirmStart,
	EPHEMERAL_RESET,
	endInvite,
	later,
	nowPlayingEvent,
	playing,
	publishQueue,
	songStart,
	stage
} from './player-stage';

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
export function startHeld(deps: HubDeps, id: string): void {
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

/** Right after a song becomes the one on stage: its intro when a phone of its singers shows Start; a call of
 *  `callWaitSec` when none does but the TV shows intros and someone waits behind; else it plays now. With no TV it
 *  waits in its intro either way (#5513), with no count when no phone shows Start. The caller publishes. */
export function beginIntro(deps: HubDeps, entry: QueueEntry): void {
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

/** How often an intro held by an ending night looks again. */
const INTRO_RECHECK_MS = 1000;

/** The song on stage back in its intro, at `positionSec` (a Restart's 0, a Resume's seek kept), so its singer still
 *  starts it (#4641). */
export function reIntro(deps: HubDeps, entry: QueueEntry, positionSec = 0): void {
	deps.state.setPlayback({ positionSec, isPlaying: true, pausedBy: null, startedAt: null });
	beginIntro(deps, entry);
}

/** The intro ends: the song plays from now. */
export function leaveIntro(deps: HubDeps): void {
	delete roomOf(deps.state).introFor;
	deps.state.setPlayback({ isPlaying: true, introUntil: null, startedAt: nowMs(deps) });
	endInvite(deps, deps.state.playback.currentEntryId);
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
export function advance(deps: HubDeps, outcome: TurnEnd): QueueEntry | null {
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
