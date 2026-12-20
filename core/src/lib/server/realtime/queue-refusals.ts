// The rules a queue command must pass, as pure reads of the room (#5852, #5428): each returns the refusal, or null.
// `hub.ts` decides and applies; nothing here writes. See docs/ARCHITECTURE.md §3.

import type { ClientCommand, QueueEntry, Ordering, QueueOp, DuetQueueOp, TurnMomentQueueOp } from '../../contract';
import { canRetry, inLine, isWaiting, singHistoryFrom } from '../../contract';
import { controlNeeded, othersMaySkip, type ControlledOp } from '../../contract/controls';
import { en } from '../../copy/en';
import type { RoomControl } from '../../contract/roles';
import { SONG_BANNED_REFUSAL } from '../../contract/banned';
import { ENTRY_STATUSES } from '../state/persistence-repository';
import { FAILED_TWICE, entryPrefsRefusal, onDeckOpRefusal, type OnDeckOp } from './on-deck-ops';
import { forRoomOpRefusal, type ForRoomOp } from './for-room-op';
import { surpriseOpRefusal, type SurpriseOp } from './surprise-op';
import { duetOpRefusal, inviteeRefusal, turnRight, turnRole } from './duet-op';
import { turnMomentRefusal } from './turn-moment-op';
import { NOT_WAITING, notYours, refuse, unknownEntry, type Refusal } from './refusal';
import { heldOnDeck, stealsHeld } from '../rotation';
import type { HubDeps, RoomRead } from './hub';

/** The refusal a reorder that would steal On deck gets (`stale`); it names the held entry's id for the logs. */
const ON_DECK_HELD = 'on deck is held';
const onDeckHeld = (held: QueueEntry): Refusal => refuse('stale', `${ON_DECK_HELD}: ${held.id}`);
/** D-11: a song that failed tonight takes no new turn and no swap (#5324). */
const CANT_TONIGHT = refuse('cant_make', 'this song failed tonight');

// queue_entries.status is the single source of truth for the entry-status VALUE LIST; its enumValues are read below ONLY to CLASSIFY
// a rejected status for the operator log, never to gate the add arm — that allowed set is the single literal 'queued'. The column is
// NOT an enforcing enum at runtime (`text NOT NULL`, no CHECK constraint; drizzle's `enum:` is compile-time only), so what
// write-behind persistence ACTUALLY rejects is NOT NULL alone — never an enum, never finiteness: an off-enum status or a non-finite
// addedAt persist SILENTLY. The add-arm guard keeps `status` honest; the nextAddedAt() re-stamp seam does the same for `addedAt`.
// Its value list is ENTRY_STATUSES, from the queue's repository.

/**
 * Ops that name an EXISTING entry and may be issued by a client — derived from `QueueOp` rather than listed,
 * so a new `{ id }`-bearing op joins this type automatically. `status` and `play-failed` are excluded because they
 * are server-owned and refused outright; the on-deck ops and `line.move-mine` because they are owner-only.
 */
export type EntryMutatingOp = Exclude<
	Extract<QueueOp, { id: string }>['op'],
	| 'status'
	| 'play-failed'
	| 'line.move-mine'
	| OnDeckOp['op']
	| ForRoomOp['op']
	| SurpriseOp['op']
	| DuetQueueOp['op']
	| TurnMomentQueueOp['op']
>;

/** What a refused room control says on the old wire (its toast); the D-01 `reject` carries `locked`, with no host. */
export const LOCKED_REFUSAL = 'The host locked this.';
/** A new turn past the room's songs per guest (D-43). */
export const PICK_LIMIT_REFUSAL = en.errors.pick_limit;
const NOT_JOINED: Refusal = refuse('not_joined', 'join the room first');
const badRequest = (reason: string): Refusal => refuse('bad_request', reason);
/** A turn `prepareAdd` won't book, for an add, a swap or a line Undo: `detail.reason` says why to the phone
 *  (`over-limit`, the singer's cap, #4743). A metadata-only song (`not-processable`) is `cant_make`, as HTTP's
 *  `/api/process` says it (#5051). */
export const turnRefusal = (r: { error: string; reason?: string }): Refusal =>
	refuse(
		r.reason === 'not-processable' ? 'cant_make' : 'bad_request',
		r.error,
		r.reason ? { reason: r.reason } : undefined
	);

/** Null when the add of `entry` may have one more waiting turn under the room's `songsPerGuest` (D-43), else the
 *  refusal. Every waiting turn counts, ready, being made or held alike, so no maker in the room books no more than
 *  this. A re-add of a turn already in the line (a resend after a restart, the optimistic echo) books nothing new. */
export function pickLimitRefusal(
	deps: Pick<RoomRead, 'getSettings' | 'state'>,
	entry: Pick<QueueEntry, 'id' | 'singerId'>
): Refusal | null {
	const limit = deps.getSettings?.().room.songsPerGuest;
	if (limit == null || deps.state.entries.some((e) => e.id === entry.id)) return null;
	const singerId = entry.singerId;
	const waiting = deps.state.entries.filter((e) => e.singerId === singerId && isWaiting(e)).length;
	return waiting >= limit ? refuse('pick_limit', PICK_LIMIT_REFUSAL) : null;
}

/** D-49's one guard, wherever a turn gets a song (`line.add`, `line.swap`, Add all through `line.add`). */
export function assertNotBanned(deps: Pick<HubDeps, 'bannedShame'>, mediaId: string): Refusal | null {
	const shame = deps.bannedShame?.(mediaId);
	return shame ? refuse('song_banned', `${SONG_BANNED_REFUSAL}: ${shame}`, { shame }) : null;
}

/** Null when the sender may use `control`, else the refusal. */
export function roomRefusal(deps: Pick<HubDeps, 'roomGate'>, control: RoomControl): Refusal | null {
	const gate = deps.roomGate?.(control);
	if (!gate || gate.ok) return null;
	return gate.code === 'locked' ? refuse('locked', LOCKED_REFUSAL) : NOT_JOINED;
}

/** Derived here rather than passed in, so exactly one place decides "current" ordering — via the SHARED
 *  singHistoryFrom, so it matches what the phone computes from the same records. */
export function orderingOf(deps: Pick<HubDeps, 'getSettings' | 'listSingers'>): Ordering {
	const singers = deps.listSingers?.();
	return {
		order: deps.getSettings?.().room.queueOrder,
		lastSungAt: singers ? singHistoryFrom(singers) : undefined
	};
}

/** A failed or picking turn has no grip (G-20); the D-01 `reject` names it in `detail.reason`. */
const FAILED_TURN = refuse('bad_request', 'a failed turn cannot move', { reason: 'failed_turn' });

/** `line.move-mine` (D-38): your own waiting turn only, and no room lock reaches it (03 §1.5), but On deck still holds. */
function mineMoveRefusal(op: Extract<QueueOp, { op: 'line.move-mine' }>, deps: RoomRead): Refusal | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return unknownEntry(op.id);
	if (!Number.isInteger(op.toSeq)) return badRequest(`invalid toSeq: ${String(op.toSeq)}`);
	if (target.singerId !== deps.actorSingerId) return notYours;
	// A stepped-out turn has no place among yours to move to (D-37), as `reorderWithinSinger` permutes the line only.
	if (!inLine(target)) return NOT_WAITING;
	if (target.status === 'picking') return FAILED_TURN;
	const ordering = orderingOf(deps);
	const entries = deps.state.entries as QueueEntry[];
	const held = heldOnDeck(entries, deps.mediaById, ordering, deps.listAway?.() ?? []);
	if (held && held.singerId !== deps.actorSingerId && stealsHeld(entries, op, held, ordering)) return onDeckHeld(held);
	return null;
}

/**
 * The one gate for every entry op. Order is the whole contract:
 *  1. unknown entry first, so a ghost id never reports as a permission problem;
 *  2. `toIdx` shape next — a non-integer is refused rather than silently clamped to 0 by `moveToIndex`;
 *  3. the room control (`controlNeeded`, contract/controls.ts): a locked `line` never reaches your own song (03 §1.5),
 *     but for `line.move` and `line.play-next`, which change the room's order and ask for every turn (D-04).
 *  4. ON DECK IS HELD, last, and keyed on the HELD entry's owner, not the moved one's: a reorder by anyone but Theo may
 *     not move Theo's On deck entry or land a row in front of it — Ana's own song included (proposal 14,
 *     `heldOnDeck`). Theo keeps every move he has. Removal is not a reorder and is not held.
 */
function entryOpRefusal(op: Extract<QueueOp, { op: EntryMutatingOp }>, deps: RoomRead): Refusal | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return unknownEntry(op.id);
	if (op.op === 'line.move' && !Number.isInteger(op.toIdx)) return badRequest(`invalid toIdx: ${String(op.toIdx)}`);
	// Refused rather than a silent no-op, so the D-01 `reject` can say `stale`: only the waiting line reorders.
	if ((op.op === 'line.move' || op.op === 'line.play-next') && !inLine(target)) return NOT_WAITING;
	if (op.op === 'line.swap') {
		// A `picking` turn's swap puts it back in the line, so it is the singer's own pick, like their Try again
		// (on-deck-ops.ts): nobody else may spend it or push the turn ahead of whoever is On deck (#1047 r2). A joined
		// duet partner shares it (#5132, G-25 §5).
		if (target.status === 'picking' && !turnRight('retry', turnRole(target, deps.actorSingerId))) return notYours;
		if (!deps.mediaById.has(op.mediaId)) return badRequest(`unknown media: ${op.mediaId}`);
		// Swapping TO a banned song is refused; away from one, or a Try again of the same song, is not (D-49).
		const banned = op.mediaId === target.mediaId ? null : assertNotBanned(deps, op.mediaId);
		if (banned) return banned;
		// A turn swap takes a ready song only (G-10 §7, G-25 §11, the #5325 ruling), G-21's from the line too: one still
		// to be made would leave the turn waiting while it is. The same song again is a Try again, under its own limit.
		if (op.mediaId !== target.mediaId) {
			if (deps.failedTonight?.(op.mediaId)) return CANT_TONIGHT;
			if (deps.songReady && !deps.songReady(op.mediaId)) return refuse('cant_make', 'only a ready song can swap in');
		}
		// `applyOp` would no-op anyway; refused so the phone's optimistic copy is rolled back rather than kept.
		if (!isWaiting(target)) return refuse('stale', 'only a waiting turn can change song');
		// REQUIRED and range-checked like a preset: absent would read as "keep the dead song's key" on apply.
		if (op.keyShift === undefined) return badRequest('missing keyShift');
		const prefs = entryPrefsRefusal({ keyShift: op.keyShift, guideLevel: op.guideLevel });
		if (prefs) return prefs;
		// A guide preset is the singer's own voice (on-deck-ops.ts), so `canRoom('line')` does not reach it.
		if (op.guideLevel != null && target.singerId !== deps.actorSingerId) return notYours;
		// The SAME song again is a Try again, not a new chance: it keeps its retry count, so it is held to the same limit.
		if (op.mediaId === target.mediaId && target.status === 'picking' && !canRetry(target)) return FAILED_TWICE;
		// "Sing {title} instead" (#5439): only a failed turn's swap drops, and only the same singer's other waiting turn
		// that holds the new song. It asks what the swap asks, since both turns are the one singer's.
		if (op.dropId !== undefined) {
			const drop = deps.state.entries.find((e) => e.id === op.dropId);
			if (!drop || drop.id === target.id || !isWaiting(drop)) return refuse('stale', 'the later turn has moved on');
			if (target.status !== 'picking') return badRequest('only a failed turn swaps a later one in');
			if (drop.singerId !== target.singerId || drop.mediaId !== op.mediaId)
				return badRequest('the later turn does not hold this song');
		}
	}
	const mine = target.singerId === deps.actorSingerId;
	// Removing the playing entry ends the song, so it is a skip (contract/controls.ts). Nothing else a client sends
	// reaches the playing entry: reorders index waiting rows only, and a swap needs a waiting turn.
	const onStage = op.op === 'line.remove' && op.id === deps.state.playback.currentEntryId;
	// `satisfies`: a new entry-mutating op cannot COMPILE until controls.ts says which control it asks for.
	const control = controlNeeded(op.op satisfies ControlledOp, { onStage, mine });
	if (control === 'skip' && !othersMaySkip(deps.getSettings?.().room.whoCanSkip, !!deps.isHost?.()))
		return refuse('not_yours', 'only the singer can skip this song');
	const refused = control ? roomRefusal(deps, control) : null;
	if (refused) return refused;
	// A swap moves no turn, as a remove does not, so the On deck hold (a guard on reorders) does not judge it:
	// Pick another keeps the singer's spot. The dead song it replaces was never On deck, since only a playable one is.
	if (op.op === 'line.remove' || op.op === 'line.swap') return null;
	const ordering = orderingOf(deps);
	const entries = deps.state.entries as QueueEntry[];
	const held = heldOnDeck(entries, deps.mediaById, ordering, deps.listAway?.() ?? []);
	if (held && held.singerId !== deps.actorSingerId && stealsHeld(entries, op, held, ordering)) return onDeckHeld(held);
	return null;
}

/** The old wire's text for a refused command, or null if valid; `commandRefusal` carries the code with it. */
export function validateCommand(cmd: ClientCommand, deps: RoomRead): string | null {
	return commandRefusal(cmd, deps)?.reason ?? null;
}

/** Validate a command against current state: null if valid, else the refusal with its D-01 code. */
export function commandRefusal(cmd: ClientCommand, deps: RoomRead): Refusal | null {
	// Envelope BEFORE destructuring: a frame with no `command`/`op`/`clientOpId` must fail here, not
	// crash on the next property read.
	if (!cmd || typeof cmd !== 'object') return badRequest('malformed command');
	if (!cmd.clientOpId) return badRequest('missing clientOpId');
	if (!cmd.op || typeof cmd.op !== 'object' || typeof cmd.op.op !== 'string') return badRequest('malformed op');
	// Identity BEFORE shape: actorSingerId (from the session, never the client) gates every mutation.
	if (!deps.actorSingerId) return NOT_JOINED;
	const { op } = cmd;
	switch (op.op) {
		case 'line.add': {
			if (!op.entry?.id) return badRequest('missing entry id');
			// singerId is NOT NULL in queue_entries: reject here rather than throw mid-flush.
			if (!op.entry.singerId) return badRequest('missing singerId');
			// Rejected rather than silently rewritten, which would desync the sender's optimistic copy.
			if (op.entry.singerId !== deps.actorSingerId) return badRequest('singerId does not match this session');
			if (!deps.mediaById.has(op.entry.mediaId) || deps.isDeleting?.(op.entry.mediaId))
				return badRequest(`unknown media: ${op.entry.mediaId}`);
			// applyOp overwrites in place on id match, so an id colliding with a DIFFERENT live entry would
			// let one phone hijack another's turn and orphan the displaced media's process. Re-adding the
			// SAME identity onto a still-waiting row IS allowed (optimistic echo, idempotent redelivery).
			const existing = deps.state.entries.find((e) => e.id === op.entry.id);
			if (
				existing &&
				(existing.singerId !== op.entry.singerId || existing.mediaId !== op.entry.mediaId || !isWaiting(existing))
			)
				return badRequest(`entry id already taken: ${op.entry.id}`);
			// Held by another room's line: the write would fail on the key, and retry forever, holding back the line.
			if (!existing && deps.turnIdElsewhere?.(op.entry.id)) return badRequest(`entry id already taken: ${op.entry.id}`);
			// Inside End the night's Undo a new turn would be acked and then cleared by the close; a re-add of a turn
			// already in the line is still re-acked (#5229).
			if (!existing && deps.nightEnding?.()) return refuse('room_ended', 'the night is ending');
			// A new turn only: one already in the line stays when its song is banned later (D-49).
			const banned = existing ? null : assertNotBanned(deps, op.entry.mediaId);
			if (banned) return banned;
			// Only `status` reaches the queue verbatim from the client. `addedAt` is re-stamped from the
			// room's monotonic nextAddedAt() at the seam below; `rotationSeq` is server-owned via applyOp.
			if (!Number.isFinite(op.entry.addedAt)) return badRequest('invalid addedAt');
			if (op.entry.status !== 'queued') {
				// Classify for the operator log only: 'playing'/'done' are real column values but
				// server-owned lifecycle states a client must never mint directly.
				const known = ENTRY_STATUSES.includes(op.entry.status);
				return badRequest(
					`invalid status: ${String(op.entry.status)} (${known ? 'server-owned' : 'off-enum'}; a client may only add a queued entry)`
				);
			}
			// The `partner` ask (D-07): an invite or an open call, never a partner already joined. A re-add keeps the
			// server's duet, so only a NEW turn's ask is judged.
			const ask = op.entry.duet;
			if (ask && !existing) {
				if (ask.state === 'invited') {
					const refused = inviteeRefusal(ask.to, op.entry.singerId, deps);
					if (refused) return refused;
				} else if (ask.state !== 'open') return badRequest(`invalid duet: ${String(ask.state)}`);
			}
			const prefs = entryPrefsRefusal(op.entry);
			if (prefs || existing) return prefs;
			if (deps.failedTonight?.(op.entry.mediaId)) return CANT_TONIGHT;
			// G-05 §11: one singer never holds the same song twice in the line, from two phones or a late replay (#5329).
			// A duet partner's turn is someone else's.
			const { mediaId } = op.entry;
			const mine = (e: QueueEntry) => e.singerId === deps.actorSingerId && e.mediaId === mediaId && isWaiting(e);
			return deps.state.entries.some(mine) ? refuse('duplicate', 'this song is already in your songs') : null;
		}
		case 'duet.invite':
		case 'duet.ask':
		case 'duet.open':
		case 'duet.accept':
		case 'duet.decline':
		case 'duet.leave':
			return duetOpRefusal(op, deps);
		case 'duet.expire':
			// SERVER-OWNED: the clock and On deck end an invite (duet-expiry.ts), never a phone.
			return badRequest('duet.expire is server-owned');
		case 'line.move-mine':
			return mineMoveRefusal(op, deps);
		case 'line.remove':
		case 'line.move':
		case 'line.play-next':
		case 'line.swap':
			return entryOpRefusal(op, deps);
		case 'turn.prefs':
		case 'line.let-others-first':
		case 'turn.retry':
			return onDeckOpRefusal(op, deps);
		case 'turn.for-room':
			return forRoomOpRefusal(op, deps);
		case 'turn.ready':
		case 'line.step-out':
		case 'line.step-in':
			return turnMomentRefusal(op, deps);
		case 'turn.surprise':
			return surpriseOpRefusal(op, deps);
		case 'status':
			// SERVER-OWNED: only player.ts calls applyQueueOp directly for a status change. From a client it
			// could forge a second 'playing' entry, or retire a song whose process keeps running.
			return badRequest('status is server-owned');
		case 'play-failed':
			// Only the TV's telemetry may say a song failed; from a phone it would hold anyone's turn.
			return badRequest('play-failed is server-owned');
		default:
			// Reject rather than fall out of the switch as undefined, which the caller reads as "valid".
			return badRequest(`unknown op: ${String((op as { op?: unknown }).op)}`);
	}
}
