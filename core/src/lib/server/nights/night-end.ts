// D-39 party lifecycle on D-23 End the night (H-03, H-09, S-07): Start the party, End now with its 1-minute Undo and
// the close after it, and One more song then end. Inside the window nothing new starts and the line and code stay;
// the close ends the night, expires the code (D-19) and clears the line. Who ended it, and the turn the night ends
// after, are on the open night's row (#5429), so a restart keeps them. See docs/SERVER.md#party-lifecycle. Relative imports only:
// ws/room.ts reaches this.

import { inLine, isWaiting, type ServerEvent } from '../../contract';
import type { PersonRef } from '../../contract/roles';
import type { EndAfterState, EndedState, EndNightResult, EndWhen } from '../../contract/night';
import type { ErrorCode } from '../../contract/errors';
import type { EncoreApp } from '../app';
import type { NightEndDeps } from './deps';
import { QUEUE_CHANGED, endStage, reconcileOnReady } from '../realtime';
import { rotateRoomCode } from '../rooms/code';
import { forgetRemovals } from '../singers/remove';
import { featureForPhase, unfeatureHand } from '../crates/featured';

/** The Undo window (D-23: 1 min). */
export const END_UNDO_MS = 60_000;
/** A song on stage with less than this left finishes; any other stops (D-23's edge). */
export const FINISHES_UNDER_SEC = 30;

export type SetTimer = (ms: number, run: () => void) => void;
const defaultTimer: SetTimer = (ms, run) => void setTimeout(run, ms).unref?.();

type App = Pick<EncoreApp, 'rooms' | 'activeRoomId' | 'now'>;

interface Pending {
	/** `nights.ending_at`, read once; null while the night goes on. */
	at: number | null;
	/** End the night paused the song on stage, so an Undo plays it again. `nights.ended_paused`, so a restart keeps it. */
	paused: boolean;
	/** Bumped by every end, Undo and close, so a timer only closes the end that armed it. */
	gen: number;
}

// On the app, under a global key: a build loads this file twice (the routes' bundle and server.ts's ws/room.ts), and
// a module-level map gave each its own copy, so the sockets never heard an end the route had made.
const PENDING = Symbol.for('encore.nightEnd');

function pending(app: App): Pending {
	const holder = app as App & { [PENDING]?: Pending };
	return (holder[PENDING] ??= {
		at: app.rooms.endedAt(app.activeRoomId),
		paused: app.rooms.endedPaused(app.activeRoomId),
		gen: 0
	});
}

const iso = (ms: number) => new Date(ms).toISOString();

/** D-39: has the party started? `nights.party_started_at !== null`: nothing goes on stage before H-03's Start the party. */
export function partyStarted(app: App): boolean {
	return app.rooms.startedAt(app.activeRoomId) !== null;
}

/** The phase clock moves only while the party is on: not before Start, and not inside End now's window (#4944,
 *  #5087). */
export function phaseClockRuns(app: App): boolean {
	return partyStarted(app) && pending(app).at === null;
}

/** `POST /api/room/start`: `started_at` once, then the first turn starts under the normal rules. */
export function startParty(app: NightEndDeps): { ok: true; startedAt: string } | { ok: false; code: ErrorCode } {
	settleNightEnd(app);
	if (pending(app).at !== null) return { ok: false, code: 'room_ended' };
	const now = app.now();
	if (!app.rooms.start(app.activeRoomId, now)) return { ok: false, code: 'stale' };
	reconcileOnReady(app.serverHub());
	app.outbox.roomChanged();
	return { ok: true, startedAt: iso(now) };
}

/** The ender as the open night's row keeps it; a row from before D-39 names nobody (`singerId: ''`). */
const endedBy = (app: App): PersonRef => app.rooms.endedBy(app.activeRoomId) ?? { singerId: '' };

/** `RoomView.ended` while the Undo is open, else null. It reads the clock and the room but settles nothing: a window
 *  that ran out reads as closed already. */
export function endedView(app: App): EndedState | null {
	const p = pending(app);
	if (p.at === null || app.now() >= p.at + END_UNDO_MS) return null;
	return { at: iso(p.at), undoUntil: iso(p.at + END_UNDO_MS), by: endedBy(app) };
}

/** `RoomView.endAfter`: One more song, then end, while it waits. */
export function endAfterView(app: NightEndDeps): EndAfterState | null {
	const e = app.rooms.endAfter(app.activeRoomId);
	return e && { turnId: e.turnId, by: askerOf(app, e.bySingerId), at: iso(e.at) };
}

/** Who asked for One more song; `''` once their phone was deleted (the request stays, #5743), as `endedBy` reads. */
function askerOf(app: Pick<EncoreApp, 'singers'>, singerId: string | null): PersonRef {
	if (!singerId) return { singerId: '' };
	const personId = app.singers.byId(singerId)?.personId;
	return personId ? { singerId, personId } : { singerId };
}

/** Nothing new starts: before the party does (D-39), inside End the night's window (D-23), and once One more song's
 *  turn has been sung (its End now runs as the turn ends). */
export function stageHeld(app: NightEndDeps): boolean {
	if (!partyStarted(app) || app.rooms.endedAt(app.activeRoomId) !== null) return true;
	const e = app.rooms.endAfter(app.activeRoomId);
	return !!e && app.rooms.endAfterStaged(app.activeRoomId) && !onLine(app, e.turnId);
}

/** Is the turn still to be sung or on stage? */
function onLine(app: NightEndDeps, turnId: string): boolean {
	const entry = app.state.entries.find((e) => e.id === turnId);
	return !!entry && (isWaiting(entry) || app.state.playback.currentEntryId === turnId);
}

/** The first turn the player could start next, never the one on stage ("one more song" means the next one): a turn
 *  stepped out (D-37) or picking a new song is passed over, as `nextPlayable` passes it (#5307). */
const firstWaiting = (app: NightEndDeps) =>
	app.state.entries
		.sort((a, b) => a.rotationSeq - b.rotationSeq)
		.find((e) => inLine(e) && e.status === 'queued' && e.id !== app.state.playback.currentEntryId) ?? null;

export type EndRefusal = { ok: false; code: Extract<ErrorCode, 'stale' | 'room_ended'> };

/** `POST /api/room/night/end`. A second end while one is open is `410 room_ended` (the first won); a second One more
 *  song, or one with nothing waiting, is `409 stale`. End now clears a pending One more song. */
export function endNight(
	app: NightEndDeps,
	by: PersonRef,
	when: EndWhen = 'now',
	setTimer: SetTimer = defaultTimer
): ({ ok: true } & EndNightResult) | EndRefusal {
	settleNightEnd(app);
	const p = pending(app);
	if (p.at !== null) return { ok: false, code: 'room_ended' };
	if (when === 'after-next') {
		const next = firstWaiting(app);
		if (app.rooms.endAfter(app.activeRoomId) || !next) return { ok: false, code: 'stale' };
		app.rooms.setEndAfter(app.activeRoomId, { turnId: next.id, bySingerId: by.singerId, at: app.now() });
		app.outbox.roomChanged();
		return { ok: true, when, endAfter: endAfterView(app)! };
	}
	const now = app.now();
	app.rooms.setEndAfter(app.activeRoomId, null);
	app.rooms.setEndedAt(app.activeRoomId, now, by);
	// The row's end goes back with a command that throws, so the window does too, and the bumped `gen` voids the close
	// timer armed below (#5740).
	const was = { at: p.at, paused: p.paused };
	app.state.onRollback(() => Object.assign(p, was, { gen: p.gen + 1 }));
	Object.assign(p, { at: now, paused: false, gen: p.gen + 1 });
	// Nothing from the night asks for a decision after End now (#5087); `phases` is absent only in unit harnesses.
	app.phases?.drop();
	const { currentEntryId, positionSec, isPlaying } = app.state.playback;
	const onStage = app.state.entries.find((e) => e.id === currentEntryId);
	if (onStage) {
		const left = (app.mediaById.get(onStage.mediaId)?.durationSec ?? 0) - positionSec;
		// Paused, not ended: an Undo plays it on from here, and the close marks it done.
		if (isPlaying && !(left > 0 && left < FINISHES_UNDER_SEC)) {
			app.state.setPlayback({ isPlaying: false });
			p.paused = true;
			app.rooms.setEndedPaused(app.activeRoomId, true);
			app.publish({ type: 'playback:state', state: app.state.playback, rev: app.state.rev } satisfies ServerEvent);
		}
	}
	arm(app, setTimer);
	// T-12's "Sam ended the night" (TV SHARED §6.1, #5311).
	app.outbox.roomChanged({ key: 'notice.endNight', by, at: iso(now) });
	return { ok: true, when: 'now', at: iso(now), undoUntil: iso(now + END_UNDO_MS), by };
}

/** May `singerId` take back this end, or cancel this One more song? Its maker always may; anyone else needs `night`. */
export function undoerOf(app: NightEndDeps): string | null {
	if (pending(app).at !== null) return endedBy(app).singerId || null;
	return app.rooms.endAfter(app.activeRoomId)?.bySingerId ?? null;
}

/** `DELETE /api/room/night/end`: inside the window the line, the song and the code are as they were; with One more
 *  song pending it is cancelled and the night goes on. False when there is neither (`410 undo_expired`). */
export function undoEnd(app: NightEndDeps): boolean {
	settleNightEnd(app);
	const p = pending(app);
	if (p.at === null) {
		if (!app.rooms.endAfter(app.activeRoomId)) return false;
		app.rooms.setEndAfter(app.activeRoomId, null);
		reconcileOnReady(app.serverHub());
		app.outbox.roomChanged();
		return true;
	}
	app.rooms.setEndedAt(app.activeRoomId, null);
	const paused = p.paused;
	// A command that throws puts the row's end back, so the window comes back too, with the `gen` its close timer
	// was armed with, so that timer still closes it (#5740's End now, the other way round).
	const was = { at: p.at, paused, gen: p.gen };
	app.state.onRollback(() => Object.assign(p, was));
	Object.assign(p, { at: null, paused: false, gen: p.gen + 1 });
	const hub = app.serverHub();
	if (paused && app.state.playback.currentEntryId) {
		// Playing again clears "Paused by", as every play does: End the night's pause was no person's.
		app.state.setPlayback({ isPlaying: true, pausedBy: null });
		hub.publish({ type: 'playback:state', state: app.state.playback, rev: app.state.rev });
	}
	// A song that finished inside the window left the stage idle: the next turn starts now.
	reconcileOnReady(hub);
	app.outbox.roomChanged();
	return true;
}

/** A turn reached the stage (`onNowPlaying`): One more song's turn, once there, ends the night when it leaves. Kept on
 *  the open night's row, so a restart while it's on stage still ends the night after it (#2548). */
export function onStaged(app: NightEndDeps, turnId: string | null): void {
	const e = app.rooms.endAfter(app.activeRoomId);
	if (turnId && e?.turnId === turnId && !app.rooms.endAfterStaged(app.activeRoomId))
		app.rooms.setEndAfterStaged(app.activeRoomId, app.now());
}

/** After a turn ends or leaves the line: One more song's turn sung runs End now as its asker; that turn removed before
 *  it played moves to the next waiting one; nothing waiting ends the night at once. One more song is the next song, not
 *  that turn: moved back behind another before it starts, it follows the line's new first turn (#5229). */
export function settleEndAfter(app: NightEndDeps, setTimer: SetTimer = defaultTimer): void {
	const e = app.rooms.endAfter(app.activeRoomId);
	if (!e || pending(app).at !== null) return;
	const sung = app.rooms.endAfterStaged(app.activeRoomId);
	if (onLine(app, e.turnId)) {
		const first = sung || app.state.playback.currentEntryId === e.turnId ? null : firstWaiting(app);
		if (first && first.id !== e.turnId) {
			app.rooms.setEndAfter(app.activeRoomId, { ...e, turnId: first.id });
			app.outbox.roomChanged();
		}
		return;
	}
	const next = sung ? null : firstWaiting(app);
	if (next) {
		app.rooms.setEndAfter(app.activeRoomId, { ...e, turnId: next.id });
		app.outbox.roomChanged();
		return;
	}
	endNight(app, askerOf(app, e.bySingerId), 'now', setTimer);
}

/** The check on read and the timer's: a window that ran out closes now, once. */
export function settleNightEnd(app: NightEndDeps): void {
	const p = pending(app);
	if (p.at !== null && app.now() >= p.at + END_UNDO_MS) closeNight(app, p.at);
}

/** At boot: a window a restart cut short closes, or its timer is armed again for what is left of it. */
export function resumeNightEnd(app: NightEndDeps, setTimer: SetTimer = defaultTimer): void {
	settleNightEnd(app);
	if (pending(app).at !== null) arm(app, setTimer);
}

function arm(app: NightEndDeps, setTimer: SetTimer): void {
	const p = pending(app);
	const gen = p.gen;
	// One ms past the window, so the settle it runs reads it as due.
	setTimer(Math.max(0, p.at! + END_UNDO_MS - app.now()) + 1, () => {
		if (pending(app).gen === gen) settleNightEnd(app);
	});
}

/** The close: every waiting turn removed, the song on stage done, the night closed with who ended it, the code
 *  rotated (D-19), and the next party waits for its own Start. The recap reads tonight's turns, not the open night,
 *  so the finale still has it (D-17). */
function closeNight(app: NightEndDeps, at: number): void {
	const p = pending(app);
	const by = endedBy(app);
	// A command that throws part-way keeps the window, tonight's last song and its offline phones. The window keeps the
	// `gen` its timer was armed with, so that timer still closes it (#5774, #5791). The timer's own close runs outside
	// a command, with nothing to take back.
	const was = { ...p };
	const lastSong = app.lastSong;
	app.state.onRollback(() => {
		Object.assign(p, was);
		app.lastSong = lastSong;
	});
	Object.assign(p, { at: null, paused: false, gen: p.gen + 1 });
	// The waiting turns go first, so the stage's end below finds nothing to start; on disk now, not 250 ms later. Their
	// songs are still made: a made song is the library's, as on a leave (jobs/cancel.ts), so no job is cancelled (#5229).
	for (const entry of app.state.entries.filter(isWaiting)) {
		app.state.applyQueueOp({ op: 'line.remove', id: entry.id });
		app.publish(QUEUE_CHANGED);
	}
	// A failed write is logged and retried by the store (#4088); the night still closes.
	try {
		app.state.flushNow();
	} catch {
		/* retried by the store */
	}
	// A song still on stage was cut by End now: never sung, ended at End now (`recordTurn`), as the finale counted it
	// (#5357). A song with under 30 s left finished inside the window.
	endStage(app.serverHub(), 'cut');
	app.state.closeStage();
	// T-02's "Nice one" was tonight's (#5354).
	app.lastSong = null;
	app.nights.close(app.activeRoomId, at, by.singerId ? by : null, (undo) => app.state.onRollback(undo));
	// The next party's roster and duet check read `known()`: a phone that left tonight is not in it.
	app.presence.forgetOffline((undo) => app.state.onRollback(undo));
	// Last night's host, its locks and invites, and a removal's Undo end with it, as a leave ends them (#4850).
	app.rooms.releaseHost(app.activeRoomId);
	forgetRemovals(app);
	// A screen taken out tonight (D-41) is let back in for the next party (#4875).
	app.screens?.restoreAll?.();
	// A crate featured by hand was tonight's pick: it ends with the night (#4880). The phase is warm-up again, so its
	// linked crate is featured as at any phase start, replacing a later phase's. `crates` is absent only in unit harnesses.
	// A featured shelf was tonight's pick too (#6231).
	if (app.crates) {
		if (app.rooms.featured(app.activeRoomId).by) unfeatureHand(app);
		app.rooms.setFeaturedShelf(app.activeRoomId, null);
		featureForPhase(app, 'warmup');
	}
	// Phones online through the close are last night's now (#4811): the roster drops them at once, not a sweep later.
	app.outbox.refreshMembership();
	rotateRoomCode(app, app.activeRoomId);
	// The durable marker goes last: a crash before here leaves the night `ending` on disk, and boot closes it again
	// (#3825). Closed, it takes Start the party, End now and One more song with it: the next party waits for its Start.
	app.rooms.closeNight(app.activeRoomId);
	// Tonight's phase, its mode and Last call: the next night starts fresh, from now (#4876). Optional only for unit
	// harnesses.
	app.phases?.reset();
	// A TV card still waiting from this night never shows in the next party's lobby (#2677).
	app.outbox.tvHoldsClear();
	app.outbox.roomChanged();
}
