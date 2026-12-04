// D-23 End the night (H-09) and Party's over (S-07), with D-39's party lifecycle: Start the party, One more song then
// end, and who ended it. The end opens a 1-minute Undo; inside it nothing new starts and the line and code stay; the
// close ends the night, expires the code (D-19) and clears the line. See docs/SERVER.md#end-the-night. Relative
// imports only: ws/room.ts reaches this.

import { inLine, isWaiting, type ServerEvent } from '../../contract';
import type { PersonRef } from '../../contract/roles';
import type { EndAfterState, EndedState } from '../../contract/state';
import type { EndNightResult, EndWhen } from '../../contract/night';
import type { ErrorCode } from '../../contract/errors';
import { serverHub, type EncoreApp } from '../app';
import { endStage, reconcileOnReady } from '../realtime/player';
import { rotateRoomCode } from '../rooms/code';
import type { StoredEndAfter } from '../rooms/repository';

/** The Undo window (D-23: 1 min). */
export const END_UNDO_MS = 60_000;
/** A song on stage with less than this left finishes; any other stops (D-23's edge). */
export const FINISHES_UNDER_SEC = 30;

export type SetTimer = (ms: number, run: () => void) => void;
const defaultTimer: SetTimer = (ms, run) => void setTimeout(run, ms).unref?.();

type Lifecycle = Pick<EncoreApp, 'rooms' | 'activeRoomId' | 'now'>;

interface Pending {
	/** `rooms.ended_at`, read once; null while the night goes on. */
	at: number | null;
	/** `rooms.ended_by_*`: who ended it. */
	by: PersonRef;
	/** End the night paused the song on stage, so an Undo plays it again. */
	paused: boolean;
	/** Bumped by every end, Undo and close, so a timer only closes the end that armed it. */
	gen: number;
	/** `rooms.end_after_*`, read once: One more song, then end, while it waits. */
	endAfter: StoredEndAfter | null;
	/** The last song's turn once it has been on stage, so its leaving the stage reads as finished, not removed. */
	reached: string | null;
}

const pendingOf = new WeakMap<object, Pending>();

function pending(app: Lifecycle): Pending {
	let p = pendingOf.get(app);
	if (!p) {
		const id = app.activeRoomId;
		const at = app.rooms.endedAt(id);
		const by = app.rooms.endedBy(id) ?? { singerId: '' };
		pendingOf.set(app, (p = { at, by, paused: false, gen: 0, endAfter: app.rooms.endAfter(id), reached: null }));
	}
	return p;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** A singer as a PersonRef, with their kept person when they have one. */
function refOf(app: Pick<EncoreApp, 'singers'>, singerId: string): PersonRef {
	const personId = app.singers.byId(singerId)?.personId;
	return personId ? { singerId, personId } : { singerId };
}

/** `RoomView.ended` while the Undo is open, else null. Pure: a window that ran out reads as closed already. */
export function endedView(app: Lifecycle): EndedState | null {
	const p = pending(app);
	if (p.at === null || app.now() >= p.at + END_UNDO_MS) return null;
	return { at: iso(p.at), undoUntil: iso(p.at + END_UNDO_MS), by: p.by };
}

/** `RoomView.endAfter`: the last song's turn while One more song, then end, waits; else null. */
export function endAfterView(app: Lifecycle & Pick<EncoreApp, 'singers'>): EndAfterState | null {
	const e = pending(app).endAfter;
	return e ? { turnId: e.turnId, by: refOf(app, e.bySingerId), at: iso(e.at) } : null;
}

/** `RoomView.started`: Start the party was pressed (`rooms.started_at`). */
export function partyStarted(app: Lifecycle): boolean {
	return app.rooms.startedAt(app.activeRoomId) !== null;
}

/** No song starts: before Start the party, inside End the night's Undo, or once the last song has had its turn. */
export function stageHeld(app: Lifecycle): boolean {
	const p = pending(app);
	if (!partyStarted(app) || p.at !== null) return true;
	return !!p.endAfter && p.reached === p.endAfter.turnId;
}

export type Refusal = { ok: false; status: number; code: ErrorCode; detail?: Record<string, string> };

/** `POST /api/room/start`: the party starts, once, and the first turn in line starts under the normal rules. Not
 *  while the night is ended (`410 room_ended`); there is no Stop the party.
 *  shortcut: `started_at` stays set past End the night's close, so a room's next night needs no second Start; revisit
 *  when H-03 asks for one. */
export function startParty(app: EncoreApp): { ok: true; startedAt: string } | Refusal {
	settleNightEnd(app);
	if (pending(app).at !== null) return refused(410, 'room_ended');
	const now = app.now();
	if (!app.rooms.start(app.activeRoomId, now)) return refused(409, 'stale', { reason: 'started' });
	reconcileOnReady(serverHub(app));
	app.roomChanged?.();
	return { ok: true, startedAt: iso(now) };
}

const refused = (status: number, code: ErrorCode, detail?: Record<string, string>): Refusal => ({
	ok: false,
	status,
	code,
	...(detail && { detail })
});

/** `POST /api/room/night/end`. `now` ends it with the Undo open; `after-next` marks the first waiting turn the last
 *  song. A second end while one is open is `410 room_ended`: the first one wins. */
export function endNight(
	app: EncoreApp,
	by: PersonRef,
	when: EndWhen = 'now',
	setTimer: SetTimer = defaultTimer
): { ok: true; result: EndNightResult } | Refusal {
	settleNightEnd(app);
	const p = pending(app);
	if (p.at !== null) return refused(410, 'room_ended');
	if (when === 'after-next') {
		if (p.endAfter) return refused(409, 'stale', { reason: 'ending' });
		// The next one, never the turn on stage: "one more song" is the song after this one.
		const next = firstWaiting(app);
		if (!next) return refused(409, 'stale', { reason: 'nothing-waiting' });
		setEndAfter(app, { turnId: next, bySingerId: by.singerId, at: app.now() });
		app.roomChanged?.();
		return { ok: true, result: { when: 'after-next', endAfter: endAfterView(app)! } };
	}
	const at = endNow(app, by, setTimer);
	return { ok: true, result: { when: 'now', at: iso(at), undoUntil: iso(at + END_UNDO_MS), by } };
}

/** The line as phones see it (room-snapshot.ts): the waiting turns by `rotationSeq`, the one on stage not among them. */
function firstWaiting(app: EncoreApp): string | null {
	const stage = app.state.playback.currentEntryId;
	const line = app.state.entries.filter((e) => e.id !== stage && inLine(e));
	return line.sort((a, b) => a.rotationSeq - b.rotationSeq)[0]?.id ?? null;
}

function setEndAfter(app: EncoreApp, e: StoredEndAfter | null): void {
	const p = pending(app);
	p.endAfter = e;
	p.reached = null;
	app.rooms.setEndAfter(app.activeRoomId, e);
}

function endNow(app: EncoreApp, by: PersonRef, setTimer: SetTimer): number {
	const p = pending(app);
	const now = app.now();
	if (p.endAfter) setEndAfter(app, null);
	app.rooms.setEndedAt(app.activeRoomId, now, by);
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
	return now;
}

/** `DELETE /api/room/night/end`: inside the window the line, the song and the code are as they were; while One more
 *  song waits, it is cancelled and the night goes on. Theirs who asked for it, or anyone with `canRoom('night')`. */
export function undoEnd(app: EncoreApp, caller: PersonRef, canNight: boolean): { ok: true } | Refusal {
	settleNightEnd(app);
	const p = pending(app);
	const theirs = (by: PersonRef) =>
		by.singerId === caller.singerId || (!!by.personId && by.personId === caller.personId);
	if (p.at === null) {
		if (!p.endAfter) return refused(410, 'undo_expired');
		if (!canNight && !theirs(refOf(app, p.endAfter.bySingerId))) return refused(403, 'forbidden');
		setEndAfter(app, null);
		app.roomChanged?.();
		return { ok: true };
	}
	if (!canNight && !theirs(p.by)) return refused(403, 'forbidden');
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
	return { ok: true };
}

/** After every room change: One more song's turn finished, so the night ends; it left the line before its turn, so the
 *  one after it is the last song; nothing is left, so the night ends now (D-39's edges). */
export function checkEndAfter(app: EncoreApp, setTimer: SetTimer = defaultTimer): void {
	const p = pending(app);
	const e = p.endAfter;
	if (!e || p.at !== null) return;
	const stage = app.state.playback.currentEntryId;
	if (stage === e.turnId) {
		p.reached = e.turnId;
		return;
	}
	const by = refOf(app, e.bySingerId);
	if (p.reached === e.turnId) return void endNow(app, by, setTimer);
	if (app.state.entries.some((x) => x.id === e.turnId && inLine(x))) return;
	const next = firstWaiting(app);
	if (!next) return void endNow(app, by, setTimer);
	setEndAfter(app, { ...e, turnId: next });
	app.roomChanged?.();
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

/** The close: every waiting turn removed, the song on stage done, the night closed with who ended it, the code
 *  rotated (D-19). The recap reads tonight's turns, not the open night, so the finale still has it (D-17). */
function closeNight(app: EncoreApp, at: number): void {
	const p = pending(app);
	const by = p.by;
	app.rooms.setEndedAt(app.activeRoomId, null);
	Object.assign(p, { at: null, paused: false, gen: p.gen + 1 });
	// The waiting turns go first, so the stage's end below finds nothing to start.
	for (const entry of app.state.entries.filter(isWaiting)) {
		const { rev, canonicalOps, entries } = app.state.applyQueueOp({ op: 'line.remove', id: entry.id });
		app.publish({ type: 'queue:patch', patch: { rev, ops: canonicalOps, entries } } satisfies ServerEvent);
	}
	endStage(serverHub(app));
	app.nights.close(app.activeRoomId, at, by.singerId ? by : null);
	rotateRoomCode(app, app.activeRoomId);
	app.roomChanged?.();
}
