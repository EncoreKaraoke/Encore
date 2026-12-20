// Command intake + broadcast, decoupled from Bun.serve via a `publish` sink so it unit-tests without a
// socket. An invalid op gets op:reject to the originator ONLY, never a broadcast. See docs/ARCHITECTURE.md §3.

import type {
	ClientCommand,
	ServerEvent,
	QueueEntry,
	Media,
	PublicSinger,
	EffectiveSettings,
	QueueOp,
	UpForGrabsSong
} from '../../contract';
import { isWaiting } from '../../contract';
import type { AuthoritativeState } from '../state/store';
import type { PersonRef, RoomControl } from '../../contract/roles';
import type { RoomNotice } from '../../contract/socket';
import type { BanShame } from '../../contract/banned';
import type { RoomGate } from '../rooms/room-gate';
import { DUET_INVITE_MS } from './duet-op';
import type { Refusal } from './refusal';
import { heldOnDeck } from '../rotation';
import type { TurnEnd } from '../nights/repository';
import { commandRefusal, orderingOf, pickLimitRefusal, turnRefusal, type EntryMutatingOp } from './queue-refusals';

export type Publish = (event: ServerEvent) => void;
export type SendToOrigin = (event: ServerEvent) => void;

export interface HubDeps {
	state: AuthoritativeState;
	publish: Publish; // broadcast to the whole room
	/** Look up media to validate adds (e.g. reject unknown mediaId). */
	mediaById: Map<string, Media>;
	/** Optional: list known singers (sans token) for the sync directory. */
	listSingers?: () => PublicSinger[];
	/** Optional: presence snapshot (singer ids with a live socket) for the sync directory. */
	listOnline?: () => string[];
	/** Optional: singers in the room but unreachable — a locked phone, a pocket. Rendered greyed. */
	listAway?: () => string[];
	/** Optional: room-level separator settings snapshot for the sync directory. */
	getSettings?: () => EffectiveSettings;
	/** Optional: whether anything connected can make karaoke (`WorkerHub.canMake`), for the sync. */
	canMake?: () => boolean;
	/** Optional: whether anything connected can fetch a search result (`WorkerHub.canFetch`), for the sync. */
	canFetch?: () => boolean;
	/** Optional: whether anything connected can make a key ahead (`WorkerHub.canShift`, #5645), for the sync. */
	canShift?: () => boolean;
	/** Optional: Up for grabs for the lobby (`media/up-for-grabs.ts`); undefined leaves the field off the sync. */
	upForGrabs?: () => UpForGrabsSong[] | undefined;
	/** Optional: notified when the current entry CHANGES, for play tracking (retention's LRU signal). */
	onNowPlaying?: (entry: { id: string; mediaId: string } | null) => void;
	/** Stamp that a singer STARTED a song. MUST land BEFORE the reseq/broadcast that follow. Separate
	 *  from onNowPlaying, which is only telemetry. */
	onSang?: (singerId: string) => void;
	/** Optional: record a queue-add for popularity shortcuts. */
	recordAdd?: (mediaId: string) => void;
	/** RECORD-ON-CHECK: returns whether clientOpId already applied, AND records it. Call exactly once,
	 *  only on the path that actually applies the op — recording one that never applied falsely re-acks
	 *  its resend. */
	seenOp?: (clientOpId: string) => boolean;
	/** NON-RECORDING peek at the same ledger, for the validation-FAILURE path: a resent already-applied
	 *  op must still be re-acked, but a genuinely-invalid one must NOT enter the ledger. */
	hasOp?: (clientOpId: string) => boolean;
	/** Called AFTER `remove` applies, so it sees the post-remove queue; cancels any in-flight job for
	 *  that media (jobs/cancel.ts). */
	onEntryRemoved?: (mediaId: string, remainingEntries: QueueEntry[]) => void;
	/** A turn for `mediaId` is about to be booked by `singerId` (an add, or Pick another). Starts the song's process
	 *  when it isn't ready, and returns a refusal when that can't start (jobs/start-process.ts `prepareTurn`). */
	prepareAdd?: (mediaId: string, singerId: string) => { error: string; reason?: string } | null;
	/** D-11: making or playing this song failed tonight, so no new turn and no swap takes it (`cant_make`, #5324). */
	failedTonight?: (mediaId: string) => boolean;
	/** The song can be sung now (`isPlayable`): what a turn swap takes (#5325). Absent is no check. */
	songReady?: (mediaId: string) => boolean;
	/** Whether this turn id has been on stage (the play log): an add naming one off the line was sung already. */
	wasStaged?: (turnId: string) => boolean;
	/** Another room's line holds this turn id (phones mint ids), so an add naming it could never be written (#5706). */
	turnIdElsewhere?: (turnId: string) => boolean;
	/** Mirror of onEntryRemoved: re-prioritizes any in-flight process for that media. */
	onEntryAdded?: (mediaId: string, entries: QueueEntry[]) => void;
	/** A turn's song was swapped `from` → `to` (A-06's ", picked {swap}" on a failed song's row). */
	onSwapped?: (turnId: string, from: string, to: string) => void;
	/** The playing song's singer changed its key, for that turn's row in their night. */
	onKeyChanged?: (entryId: string) => void;
	/** A turn on stage finished, was skipped or failed, with the key and guide it ended on. */
	onTurnEnded?: (entry: QueueEntry, end: TurnEnd, endedWith: { keyShift: number; guideLevel: number | null }) => void;
	/** A song the host deleted that is waiting out its Undo window: an add of it is refused as gone. */
	isDeleting?: (mediaId: string) => boolean;
	/** D-49: whose card a banned song gets, or null; a turn never gets a banned song (`assertNotBanned`). */
	bannedShame?: (mediaId: string) => BanShame | null;
	/** Is this singer still present (here or away) or in a turn? False once a Leave or a Remove forgot them. */
	inRoom?: (singerId: string) => boolean;
	/** Resolved from the session cookie at WS upgrade; `undefined` for a socket that never joined. `add`
	 *  MUST carry THIS id, never one the client picks, or any socket could queue songs as anybody. */
	actorSingerId?: string;
	/** Who sent it, when `actorSingerId` stands in for the song's owner (a duet partner's playback op, D-07). */
	senderSingerId?: string;
	/** May the sender use this room control (D-02 `canRoom()`, against the room's opt-in host and its locks)? Asked only
	 *  for someone else's song or turn: your own are always yours. Absent reads as a room with no host. */
	roomGate?: (control: RoomControl) => RoomGate;
	/** Is the sender the room's host (D-02)? Absent reads as no. */
	isHost?: () => boolean;
	/** Is a TV connected to this room? The hold's fallback starts a song only where one can play it. Absent reads as
	 *  yes, the only safe default for a caller that cannot know: it never leaves a room paused for good. */
	tvConnected?: () => boolean;
	/** D-37: can the room's TV change the key live? False (#5645): a key set mid-song plays once a worker has made it.
	 *  Absent or undefined reads as yes. */
	tvCanKey?: () => boolean | undefined;
	/** The night is ending (D-23, inside End the night's Undo): no song starts. Absent reads as no. */
	stageHeld?: () => boolean;
	/** The gap's between-songs card (T-09, T-10, T-11) is on show, from core's clock with or without a TV: the next turn
	 *  waits for it (#5264). Asked only when a turn would start. Absent reads as no. */
	cardsDue?: () => boolean;
	/** Boot is re-encoding this song's stems (#5509): its turn waits, so no TV is handed a file about to go. Absent reads
	 *  as no. */
	stemsBusy?: (mediaId: string) => boolean;
	/** Ends the card on show now, for a person's Play; any behind it waits for the next gap (#5264). */
	endCards?: () => void;
	/** The song on stage is ending (#5264): a phase switch held for it applies before the next turn is picked. */
	songEnded?: () => void;
	/** End the night's Undo is open: the close will clear the line, so a new turn is refused `room_ended` (#5229).
	 *  Absent reads as no. */
	nightEnding?: () => boolean;
	/** D-37: does one of these singers have a phone that shows Start? Then a song of theirs waits in its intro for it.
	 *  Absent reads as no: the song starts at once, as it always has. */
	showsStart?: (singerIds: string[]) => boolean;
	/** #5161: does some TV show the intro (T-03)? Then a singer with no Start to tap is called for `callWaitSec` before
	 *  their song starts. Absent reads as no. */
	tvShowsIntro?: () => boolean;
	/** Does this singer read away (`presence.ts`)? Absent reads as no. */
	singerAway?: (singerId: string) => boolean;
	/** D-39: has the party started (`nights/night-end.ts`)? Before it has, every playback op is refused `starting`.
	 *  Absent reads as started. */
	partyStarted?: () => boolean;
	/** A room notice for every phone and the TV (D-04 `notice.line`): someone moved, removed or played next another's turn. */
	notice?: (n: RoomNotice) => void;
	/** A notice for one person's phones only: the inviter hearing their duet ask ended (D-07). */
	noticeTo?: (singerId: string, n: RoomNotice) => void;
	/** The room's clock, ms; absent is `Date.now`. A duet invite's expiry is read and stamped from it. */
	now?: () => number;
	/** Runs `run` after `ms`: a duet invite's expiry, and every stage timer in `player.ts` (the intro, the start
	 *  confirm, the failure hold, the end watch). Absent is a `setTimeout` (unref'd for the expiry). Injected by tests. */
	setTimer?: (ms: number, run: () => void) => void;
}

/** The hooks that change something: the room, the night, a job, the op ledger, a timer, a socket. */
type HubWriter =
	| 'publish'
	| 'onNowPlaying'
	| 'onSang'
	| 'recordAdd'
	| 'seenOp'
	| 'onEntryRemoved'
	| 'prepareAdd'
	| 'onEntryAdded'
	| 'onSwapped'
	| 'onKeyChanged'
	| 'onTurnEnded'
	| 'endCards'
	| 'songEnded'
	| 'notice'
	| 'noticeTo'
	| 'setTimer';

/** #5428: the room as a rule reads it. A validator typed on it can refuse or decide, never write: no writer hook, and
 *  the state's reads only, so a test hands it plain rows. Every `HubDeps` is one. */
export type RoomRead = Omit<HubDeps, HubWriter | 'state'> & {
	state: Pick<AuthoritativeState, 'entries' | 'playback' | 'stageTurns'>;
};

/** The ops that tell the room when they touch someone else's turn (D-04 Notices), and what the notice says. */
const LINE_NOTICE = {
	'line.move': 'move',
	'line.remove': 'remove',
	'line.play-next': 'play-next'
} as const satisfies Partial<Record<EntryMutatingOp, string>>;

/** The line changed: every socket's deltas are rebuilt from the room as it is now (#3963). */
export const QUEUE_CHANGED = { type: 'changed', kind: 'queue' } as const satisfies ServerEvent;

/** On success, apply + broadcast the change and return true; on failure, op:reject the originator. */
export function handleQueueCommand(cmd: ClientCommand, deps: HubDeps, sendToOrigin?: SendToOrigin): boolean {
	const run = runQueueCommand(cmd, deps);
	if (!('refused' in run)) return true;
	// Nothing to correlate a rejection to — drop silently.
	if (cmd?.clientOpId) sendToOrigin?.({ type: 'op:reject', clientOpId: cmd.clientOpId, reason: run.refused.reason });
	return false;
}

/** An add resent past the ledger's 10 min, or after a restart, whose turn has been on stage since: it applied once, so
 *  it is re-acked rather than booked again, or refused as an id taken (#4172). shortcut: a turn removed before it was
 *  sung leaves no record, so its late resend still adds it. */
function resentSungAdd(cmd: ClientCommand, deps: RoomRead): boolean {
	const id = cmd?.op?.op === 'line.add' ? cmd.op.entry?.id : undefined;
	if (!id || !deps.wasStaged) return false;
	const turn = deps.state.entries.find((e) => e.id === id);
	return (!turn || (turn.singerId === deps.actorSingerId && !isWaiting(turn))) && deps.wasStaged(id);
}

/** A remove whose turn is gone from the line: a resend past the ledger (a restart forgets it) of one that applied, or
 *  another phone's that got there first, or a turn sung and pruned since. The line is as the sender asked, so it is
 *  re-acked, not refused stale (#4603). A turn still in the line, on stage included, keeps every check. */
function goneRemove(cmd: ClientCommand, deps: RoomRead): boolean {
	const op = cmd?.op;
	return (
		op?.op === 'line.remove' &&
		!!deps.actorSingerId &&
		typeof op.id === 'string' &&
		!deps.state.entries.some((e) => e.id === op.id)
	);
}

/** What a queue command does, decided before anything is written (#5428): refused; re-acked with nothing applied
 *  (`record`: enter it in the op ledger; `resync`: the room hears `changed`); or applied, after the song its new turn
 *  needs is made (`prepare`, which may still refuse it). */
export type QueueDecision =
	| { kind: 'refused'; refused: Refusal }
	| { kind: 'reack'; record: boolean; resync: boolean }
	| { kind: 'apply'; prepare?: { mediaId: string; singerId: string } };

const REACK = { kind: 'reack', record: false, resync: true } as const;

/** The rules of one queue command, read off the room and the op ledger alone: no hook here writes. */
export function decideQueue(cmd: ClientCommand, deps: RoomRead): QueueDecision {
	// Nothing moved for a gone remove, so only its sender hears, in the ack: no room-wide re-sync.
	if (goneRemove(cmd, deps)) return { kind: 'reack', record: false, resync: false };
	if (resentSungAdd(cmd, deps)) return REACK;
	// Validate BEFORE touching any property of `cmd`: the idempotency check below reads
	// `cmd.clientOpId`, itself a crash when the frame carried no command at all.
	const err = commandRefusal(cmd, deps);
	if (err) {
		// Check the ledger BEFORE rejecting: a resend whose earlier delivery already applied now fails
		// validation (its entry was pruned, its id taken), and rejecting it would deny a success.
		// MUST be the NON-RECORDING `hasOp`, never `seenOp` — recording a genuinely-invalid, never-applied
		// op here would make its own resend falsely re-ack.
		if (cmd?.clientOpId && deps.hasOp?.(cmd.clientOpId)) return REACK;
		return { kind: 'refused', refused: err };
	}
	// An add of a turn already in the line (validation allows only the same singer, song and a waiting row) applied
	// before: a resend the ledger no longer knows, after a restart or past its 10 min. Re-acked with nothing applied, so
	// the turn keeps its place (`addedAt`) and its key and guide (#5228).
	if (cmd.op.op === 'line.add' && deps.state.entries.some((e) => e.id === (cmd.op as { entry: QueueEntry }).entry.id))
		return { kind: 'reack', record: true, resync: true };
	// A resend already applied makes nothing and books nothing; the shell's `seenOp` re-acks it.
	if (deps.hasOp?.(cmd.clientOpId)) return { kind: 'apply' };
	// A new turn past the room's songs per guest (D-43) is refused first, so no job is filed for it. A swap keeps its turn.
	const overLimit = cmd.op.op === 'line.add' ? pickLimitRefusal(deps, cmd.op.entry) : null;
	if (overLimit) return { kind: 'refused', refused: overLimit };
	// A song in a new turn that isn't ready any more is made now, or the add is refused with why (#1162). The job is the
	// turn's singer's, under their cap, though someone else may swap their song (#4728).
	if (cmd.op.op === 'line.add')
		return { kind: 'apply', prepare: { mediaId: cmd.op.entry.mediaId, singerId: deps.actorSingerId! } };
	if (cmd.op.op === 'line.swap') {
		const swapped = cmd.op.id;
		const singerId = deps.state.entries.find((e) => e.id === swapped)!.singerId;
		return { kind: 'apply', prepare: { mediaId: cmd.op.mediaId, singerId } };
	}
	return { kind: 'apply' };
}

/** `handleQueueCommand` without the old wire: whether it applied (false for a re-ack), or the refusal for the caller
 *  to send. The shell around `decideQueue`. */
export function runQueueCommand(cmd: ClientCommand, deps: HubDeps): { applied: boolean } | { refused: Refusal } {
	const decided = decideQueue(cmd, deps);
	if (decided.kind === 'refused') return { refused: decided.refused };
	if (decided.kind === 'reack') {
		if (decided.record) deps.seenOp?.(cmd.clientOpId);
		if (decided.resync) deps.publish(QUEUE_CHANGED);
		return { applied: false };
	}
	// Before `seenOp`, so a refused add never enters the ledger.
	if (decided.prepare && deps.prepareAdd) {
		const refused = deps.prepareAdd(decided.prepare.mediaId, decided.prepare.singerId);
		if (refused) return { refused: turnRefusal(refused) };
	}

	// A resend that still validates: re-ack at the current rev so the originator clears its pending op,
	// without mutating state again.
	if (deps.seenOp?.(cmd.clientOpId)) {
		deps.publish(QUEUE_CHANGED);
		return { applied: false };
	}

	if (cmd.op.op === 'line.add') deps.recordAdd?.(cmd.op.entry.mediaId); // popularity shortcut tracking

	// Captured BEFORE applying: afterwards it is gone from state, and cancellation needs to know which
	// media just lost a claim.
	// A swap takes the OLD song's claim away just as a remove does.
	const target = 'id' in cmd.op ? deps.state.entries.find((e) => e.id === (cmd.op as { id: string }).id) : undefined;
	const removedMediaId = cmd.op.op === 'line.remove' || cmd.op.op === 'line.swap' ? (target?.mediaId ?? null) : null;

	// A new turn only (a re-add of a live one was re-acked above). `addedAt` is re-stamped from the room's monotonic
	// clock: every queue-order policy ranks singers by it, so a client-supplied stamp could jump the queue. The
	// server-owned fields (`deferred`, `retries`, `forRoom`, `ready`, `outAt`, `partnerId`) are dropped rather than
	// trusted, and a new turn's ask gets the server's own expiry (D-07).
	let op: QueueOp = cmd.op;
	if (op.op === 'line.add') {
		const { entry } = op;
		op = {
			op: 'line.add',
			entry: {
				...entry,
				deferred: undefined,
				retries: undefined,
				forRoom: undefined,
				ready: undefined,
				outAt: undefined,
				// The singer may add a song as a surprise, so not even the add's frame shows it.
				surprise: entry.surprise === true || undefined,
				partnerId: undefined,
				duet: askOf(entry.duet, nowOf(deps)),
				addedAt: deps.state.nextAddedAt()
			}
		};
	}
	// `by` is the session's and `expiresAt` the server clock's, whatever the frame said.
	if (op.op === 'duet.invite') op = { ...op, expiresAt: new Date(nowOf(deps) + DUET_INVITE_MS).toISOString() };
	if (op.op === 'duet.ask')
		op = { ...op, by: deps.actorSingerId!, expiresAt: new Date(nowOf(deps) + DUET_INVITE_MS).toISOString() };
	if (op.op === 'duet.accept' || op.op === 'duet.leave') op = { ...op, by: deps.actorSingerId! };
	// Step out and in act on the SENDER's turns, at the server's time (D-37).
	if (op.op === 'line.step-out') op = { ...op, singerId: deps.actorSingerId!, at: nowOf(deps) };
	if (op.op === 'line.step-in') op = { ...op, singerId: deps.actorSingerId! };

	// An add lands behind a held On deck entry under every queue order (proposal 14, `insertEntry`).
	const held =
		op.op === 'line.add'
			? heldOnDeck(deps.state.entries as QueueEntry[], deps.mediaById, orderingOf(deps), deps.listAway?.() ?? [])
			: null;
	const { entries } = deps.state.applyQueueOp(op, { heldId: held?.id ?? null });

	// AFTER applying, so the hook sees the post-remove queue and can decide whether to cancel.
	if (removedMediaId) deps.onEntryRemoved?.(removedMediaId, entries);

	// AFTER applying, so `entries` carries the new row; only on `line.add` and `line.swap` (a new song in a turn), so
	// move/remove/status never re-prioritize a process.
	if (cmd.op.op === 'line.add') deps.onEntryAdded?.(cmd.op.entry.mediaId, entries);
	if (cmd.op.op === 'line.swap') deps.onEntryAdded?.(cmd.op.mediaId, entries);
	if (cmd.op.op === 'line.swap' && removedMediaId) deps.onSwapped?.(cmd.op.id, removedMediaId, cmd.op.mediaId);

	deps.publish(QUEUE_CHANGED);
	const what = LINE_NOTICE[cmd.op.op as keyof typeof LINE_NOTICE];
	if (what && target && target.singerId !== deps.actorSingerId) {
		// Whose song it was: the TV's "Sam took Priya's song out" (#5308).
		const owner = deps.listSingers?.().find((s) => s.id === target.singerId)?.displayName;
		deps.notice?.({
			key: 'notice.line',
			by: { singerId: deps.actorSingerId! } satisfies PersonRef,
			what,
			...(owner && { name: owner.split(/\s+/)[0] ?? owner }),
			turnId: target.id,
			at: new Date().toISOString()
		});
	}
	if (target) duetNotice(cmd.op, target, deps);
	return { applied: true };
}

const nowOf = (deps: Pick<HubDeps, 'now'>) => deps.now?.() ?? Date.now();

/** The server's copy of a `line.add` partner ask: an invite with the server's 2-minute expiry, an open call, or none. */
function askOf(ask: QueueEntry['duet'], nowMs: number): QueueEntry['duet'] {
	if (ask?.state === 'invited' && ask.to)
		return { state: 'invited', to: ask.to, expiresAt: new Date(nowMs + DUET_INVITE_MS).toISOString() };
	if (ask?.state === 'open') return { state: 'open' };
	return undefined;
}

/** D-07's two sentences: a declined invite tells only the inviter (no reason, as for an expiry or a leave); a
 *  partner dropping out tells the room the singer is solo now. The singer can't leave a joined duet (DL-BLD-62). */
function duetNotice(op: QueueOp, target: QueueEntry, deps: HubDeps): void {
	const at = new Date(nowOf(deps)).toISOString();
	// An ask (#4515) was the other way round: its singer declined, so the one who asked hears it.
	const asked = target.duet?.state === 'invited' && target.duet.asked ? target.duet.to : undefined;
	// The singer inviting someone else or opening the turn replaces a pending ask: the one who asked hears no, as for
	// a decline. A turn has one duet at a time, so an ask never waits under an invite.
	// Inviting the asker themselves is no no: their invite comes next.
	const replaced = asked && (op.op === 'duet.open' || (op.op === 'duet.invite' && op.to !== asked));
	if (op.op === 'duet.decline' || replaced)
		deps.noticeTo?.(asked ?? target.singerId, {
			key: 'notice.duetDeclined',
			by: { singerId: deps.actorSingerId! },
			turnId: target.id,
			at
		});
	// A taken-back ask was never a duet, so the room hears nothing.
	if (op.op === 'duet.leave' && target.singerId !== deps.actorSingerId && !asked)
		deps.notice?.({ key: 'notice.duetSolo', by: { singerId: target.singerId }, turnId: target.id, at });
}

/** Media records referenced by the given entries (so observers can render titles for others' adds). */
export function mediaFor(entries: QueueEntry[], deps: Pick<HubDeps, 'mediaById'>): Media[] {
	const ids = new Set(entries.map((e) => e.mediaId));
	return [...ids].map((id) => deps.mediaById.get(id)).filter((m): m is Media => m !== undefined);
}

/** The resync path. Carries the singers and the QUEUED songs' media so clients can render per-entry names; the rest of
 *  the library is `/api/library`'s job. */
export function syncEvent(
	state: AuthoritativeState,
	deps?: Pick<
		HubDeps,
		| 'mediaById'
		| 'listSingers'
		| 'listOnline'
		| 'listAway'
		| 'getSettings'
		| 'canMake'
		| 'canFetch'
		| 'canShift'
		| 'upForGrabs'
	>
): Extract<ServerEvent, { type: 'queue:sync' }> {
	return {
		type: 'queue:sync',
		rev: state.rev,
		entries: state.entries as QueueEntry[],
		singers: deps?.listSingers?.(),
		media: deps ? mediaFor(state.entries, deps) : undefined,
		online: deps?.listOnline?.(),
		away: deps?.listAway?.(),
		settings: deps?.getSettings?.(),
		canMake: deps?.canMake?.(),
		canFetch: deps?.canFetch?.(),
		canShift: deps?.canShift?.(),
		upForGrabs: deps?.upForGrabs?.()
	};
}
