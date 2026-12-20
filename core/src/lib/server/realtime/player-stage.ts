// The player's shared stage: its timer counts, what a song start writes, and the small writes every part of the
// transport (player-transport.ts) and the commands (player.ts) share. Reads come from player-decide.ts.

import type { PlaybackState, QueueEntry, ServerEvent } from '../../contract';
import { upNextAfter } from '../rotation';
import { QUEUE_CHANGED, type HubDeps } from './hub';
import { orderingOf } from './queue-refusals';
import { tellInviter } from './duet-expiry';
import { playableMadeKey } from '../media/made-keys';
import { roomOf } from './stage-room';
import { nowMs } from './player-decide';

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
export const stage = ((globalThis as Record<symbol, unknown>)[STAGE_KEY] ??= {
	awaitCount: 0,
	holdCount: 0,
	introCount: 0,
	endCount: 0
} satisfies Stage) as Stage;

/** Every stage timer runs through the room's `setTimer` (#5428), absent a plain `setTimeout`, and its work is one
 *  transaction, as a command's is (`atomically`). */
export function later(deps: HubDeps, run: () => void, ms: number): void {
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
export const EPHEMERAL_RESET = {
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
export function songStart(entry: QueueEntry, deps: Pick<HubDeps, 'mediaById'>): Partial<PlaybackState> {
	const keyShift = entry.keyShift ?? 0;
	const bakedKey = playableMadeKey(deps.mediaById.get(entry.mediaId), keyShift)?.key ?? 0;
	return { ...EPHEMERAL_RESET, keyShift, guideLevel: entry.guideLevel ?? null, bakedKey };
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

/** A TV frame for the song on stage: the TV is playing it, and its report is the room's playhead. */
export function heardTv(deps: HubDeps, entryId: string): void {
	const w = roomOf(deps.state).endWatch;
	if (w?.id === entryId) Object.assign(w, { pos: deps.state.playback.positionSec, runMs: 0, quietMs: 0 });
}

/** A Restart or a seek moved the playhead: the room's clock runs from there, even to the place it already held (a
 *  Restart at 0 with no TV report). Not a TV signal, so the quiet time stands. Not on `headRev`, which a pause and a
 *  play move too, and the time played before a pause would go. */
export function movedPlayhead(deps: HubDeps): void {
	const w = roomOf(deps.state).endWatch;
	if (w?.id === deps.state.playback.currentEntryId)
		Object.assign(w, { pos: deps.state.playback.positionSec, runMs: 0 });
}

/** The song `id` really started (the TV played it, or the fallback ran out): phones may now say "You're up". True
 *  if the room was told. */
export function confirmStart(deps: HubDeps, id: string): boolean {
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
export function beginSinging(deps: HubDeps, entry: QueueEntry): void {
	// An unanswered invite goes on stage with the turn: its intro may still bring the partner in (`endInvite`).
	deps.state.applyQueueOp({ op: 'status', id: entry.id, status: 'playing' });
	deps.onSang?.(entry.singerId);
	deps.state.reorder();
}

/** The song `id` really starts (its Start, its countdown, or no intro at all): an invite still unanswered ends now, its
 *  inviter hears so (never a silent drop), and the turn plays solo (#5332 nit 16). Every first start of a song calls it. */
export function endInvite(deps: HubDeps, id: string | null): void {
	const entry = deps.state.entries.find((e) => e.id === id);
	if (entry?.duet?.state !== 'invited') return;
	tellInviter(deps, entry, nowMs(deps));
	deps.state.applyQueueOp({ op: 'duet.expire', id: entry.id });
	publishQueue(deps);
}

/** #4641: a pause took the song on stage out of its intro, and it has not started since. Read once: any transport
 *  command forgets it. shortcut: memory only, so after a core restart that Resume plays the song, as before #4641. */
export function takePausedIntro(deps: HubDeps): QueueEntry | null {
	const { state } = deps;
	const id = roomOf(state).pausedIntro;
	delete roomOf(state).pausedIntro;
	if (!id || id !== state.playback.currentEntryId || state.playback.startedAt !== null) return null;
	return state.entries.find((e) => e.id === id) ?? null;
}

/** What a start of the song ALREADY on stage writes (a failure hold's release, a play or restart after a pause):
 *  playing, with `startedAt` stamped now unless this song already had one. A new song (Pick another, an Undo of a
 *  skip) stamps now itself: this reads the state before the new song's reset lands. A song with no `startedAt` yet (a
 *  held one, a pause in its intro) starts for the first time here, so its unanswered invite ends (`endInvite`). */
export function playing(deps: HubDeps): Partial<PlaybackState> {
	const { startedAt: was, currentEntryId } = deps.state.playback;
	if (was == null) endInvite(deps, currentEntryId);
	// No wait left either: a start before a restart's wait was resumed still clears the saved one.
	const startedAt = was ?? nowMs(deps);
	return { isPlaying: true, startedAt, pausedBy: null, introUntil: null, heldUntilMs: null };
}

/** Ends an intro some other way (a pause, a skip, a restart): nothing is waiting any more. */
export function dropIntro(deps: HubDeps): void {
	if (!roomOf(deps.state).introFor && !deps.state.playback.introUntil) return;
	delete roomOf(deps.state).introFor;
	deps.state.setPlayback({ introUntil: null });
}
