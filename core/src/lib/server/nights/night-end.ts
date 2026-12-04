// D-23 End the night (H-09) and Party's over (S-07): the end, its 1-minute Undo, and the close after it. Inside the
// window nothing new starts and the line and code stay; the close ends the night, expires the code (D-19) and clears
// the line. See docs/SERVER.md#end-the-night. Relative imports only: ws/room.ts reaches this.

import { isWaiting, type ServerEvent } from '../../contract';
import type { PersonRef } from '../../contract/roles';
import type { EndedState } from '../../contract/state';
import { serverHub, type EncoreApp } from '../app';
import { endStage, reconcileOnReady } from '../realtime/player';
import { rotateRoomCode } from '../rooms/code';

/** The Undo window (D-23: 1 min). */
export const END_UNDO_MS = 60_000;
/** A song on stage with less than this left finishes; any other stops (D-23's edge). */
export const FINISHES_UNDER_SEC = 30;

export type SetTimer = (ms: number, run: () => void) => void;
const defaultTimer: SetTimer = (ms, run) => void setTimeout(run, ms).unref?.();

interface Pending {
	/** `rooms.ended_at`, read once; null while the night goes on. */
	at: number | null;
	/** shortcut: in memory until D-39's `ended_by_*` columns; a restart mid-window names nobody. */
	by: PersonRef;
	/** End the night paused the song on stage, so an Undo plays it again. */
	paused: boolean;
	/** Bumped by every end, Undo and close, so a timer only closes the end that armed it. */
	gen: number;
}

const pendingOf = new WeakMap<object, Pending>();

function pending(app: Pick<EncoreApp, 'rooms' | 'activeRoomId'>): Pending {
	let p = pendingOf.get(app);
	if (!p)
		pendingOf.set(app, (p = { at: app.rooms.endedAt(app.activeRoomId), by: { singerId: '' }, paused: false, gen: 0 }));
	return p;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** `RoomView.ended` while the Undo is open, else null. Pure: a window that ran out reads as closed already. */
export function endedView(app: Pick<EncoreApp, 'rooms' | 'activeRoomId' | 'now'>): EndedState | null {
	const p = pending(app);
	if (p.at === null || app.now() >= p.at + END_UNDO_MS) return null;
	return { at: iso(p.at), undoUntil: iso(p.at + END_UNDO_MS), by: p.by };
}

/** `POST /api/room/night/end`. A second end while one is open is `409 stale`: the first one's Undo still holds. */
export function endNight(
	app: EncoreApp,
	by: PersonRef,
	setTimer: SetTimer = defaultTimer
): { ok: true; undoUntil: string } | { ok: false } {
	settleNightEnd(app);
	const p = pending(app);
	if (p.at !== null) return { ok: false };
	const now = app.now();
	app.rooms.setEndedAt(app.activeRoomId, now);
	Object.assign(p, { at: now, by, paused: false, gen: p.gen + 1 });
	const { currentEntryId, positionSec, isPlaying } = app.state.playback;
	const onStage = app.state.entries.find((e) => e.id === currentEntryId);
	if (onStage) {
		const left = (app.mediaById.get(onStage.mediaId)?.durationSec ?? 0) - positionSec;
		// Paused, not ended: an Undo plays it on from here, and the close marks it done.
		if (isPlaying && !(left > 0 && left < FINISHES_UNDER_SEC)) {
			app.state.setPlayback({ isPlaying: false });
			p.paused = true;
			app.publish({ type: 'playback:state', state: app.state.playback, rev: app.state.rev } satisfies ServerEvent);
		}
	}
	arm(app, setTimer);
	app.roomChanged?.();
	return { ok: true, undoUntil: iso(now + END_UNDO_MS) };
}

/** `DELETE /api/room/night/end` inside the window: the line, the song and the code are as they were. */
export function undoEnd(app: EncoreApp): boolean {
	settleNightEnd(app);
	const p = pending(app);
	if (p.at === null) return false;
	app.rooms.setEndedAt(app.activeRoomId, null);
	const paused = p.paused;
	Object.assign(p, { at: null, paused: false, gen: p.gen + 1 });
	const hub = serverHub(app);
	if (paused && app.state.playback.currentEntryId) {
		app.state.setPlayback({ isPlaying: true });
		hub.publish({ type: 'playback:state', state: app.state.playback, rev: app.state.rev });
	}
	// A song that finished inside the window left the stage idle: the next turn starts now.
	reconcileOnReady(hub);
	app.roomChanged?.();
	return true;
}

/** The check on read and the timer's: a window that ran out closes now, once. */
export function settleNightEnd(app: EncoreApp): void {
	const p = pending(app);
	if (p.at !== null && app.now() >= p.at + END_UNDO_MS) closeNight(app, p.at);
}

/** At boot: a window a restart cut short closes, or its timer is armed again for what is left of it. */
export function resumeNightEnd(app: EncoreApp, setTimer: SetTimer = defaultTimer): void {
	settleNightEnd(app);
	if (pending(app).at !== null) arm(app, setTimer);
}

function arm(app: EncoreApp, setTimer: SetTimer): void {
	const p = pending(app);
	const gen = p.gen;
	// One ms past the window, so the settle it runs reads it as due.
	setTimer(Math.max(0, p.at! + END_UNDO_MS - app.now()) + 1, () => {
		if (pending(app).gen === gen) settleNightEnd(app);
	});
}

/** The close: every waiting turn removed, the song on stage done, the night closed, the code rotated (D-19). The
 *  recap reads tonight's turns, not the open night, so the finale still has it (D-17). */
function closeNight(app: EncoreApp, at: number): void {
	const p = pending(app);
	app.rooms.setEndedAt(app.activeRoomId, null);
	Object.assign(p, { at: null, paused: false, gen: p.gen + 1 });
	// The waiting turns go first, so the stage's end below finds nothing to start.
	for (const entry of app.state.entries.filter(isWaiting)) {
		const { rev, canonicalOps, entries } = app.state.applyQueueOp({ op: 'line.remove', id: entry.id });
		app.publish({ type: 'queue:patch', patch: { rev, ops: canonicalOps, entries } } satisfies ServerEvent);
	}
	endStage(serverHub(app));
	app.nights.close(app.activeRoomId, at);
	rotateRoomCode(app, app.activeRoomId);
	app.roomChanged?.();
}
