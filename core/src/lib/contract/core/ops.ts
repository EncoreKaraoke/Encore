// The queue's reducer: the server's hub applies a QueueOp here. No client imports it; phones take the result
// from their deltas (docs/ARCHITECTURE.md §3).

import { inLine, isWaiting, type QueueEntry, type EntryStatus } from './types';

export type QueueOp =
	| { op: 'line.add'; entry: QueueEntry } // entry.id is the client-minted ULID
	| { op: 'line.remove'; id: string }
	// Your picks among themselves (D-38): toSeq = target index into the singer's own WAITING picks (reorderWithinSinger
	// indexes waiting entries only; a playing/terminal entry never occupies a slot), NOT a rotationSeq. OWNER ONLY.
	| { op: 'line.move-mine'; id: string; toSeq: number }
	// CROSSES SINGERS: `toIdx` indexes the WHOLE waiting list, which `move` cannot express, since it only
	// permutes one singer's picks among the slots that singer already holds. Both sides rewrite the stored
	// list through `moveToIndex`, so the two cannot diverge.
	| { op: 'line.move'; id: string; toIdx: number } // toIdx = target index into the whole WAITING list (a playing/terminal entry keeps its slot and never occupies one)
	// Play next (D-04): a `line.move` to index 0 of the waiting line, i.e. first after the turn on stage; or `toIdx`,
	// right behind someone else's On deck turn, which keeps its spot (proposal 14).
	| { op: 'line.play-next'; id: string; toIdx?: number }
	// OWNER ONLY, both. ABSOLUTE values, like the `key` player command, so a resend is a no-op rather than a drift.
	| { op: 'turn.prefs'; id: string; keyShift: number; guideLevel: number | null }
	// "Not yet": a `line.move` that also spends the entry's one deferral, in ONE op so the two cannot split.
	| { op: 'line.let-others-first'; id: string; toIdx: number }
	// "Everyone's up" (proposal 41): label MY waiting song as the room's, or take it back. OWNER ONLY (DL-OWN-05).
	// ABSOLUTE, like `turn.prefs`, so a resend is a no-op rather than a toggle. Moves nothing: rotation never reads it.
	| { op: 'turn.for-room'; id: string; on: boolean }
	// "Surprise song" (#1463): hide MY waiting song from everyone else until it starts, or show it again. OWNER ONLY,
	// not the host. ABSOLUTE, like `turn.for-room`.
	| { op: 'turn.surprise'; id: string; on: boolean }
	// SAME TURN, ANOTHER SONG: "Pick another, keep your spot", also the failed-song pick (D-11). id, singer, addedAt,
	// rotationSeq and `deferred` stay, so the turn keeps its place. The PREFS do not: `keyShift` is the NEW song's
	// remembered key (absolute, as in `turn.prefs`) and the guide is the NEW song's or else the room default.
	// `dropId`: a later waiting turn of the same singer that held the new song leaves the line in the SAME op, so the line
	// never holds it twice and a failed removal leaves nothing half done (#5439).
	| { op: 'line.swap'; id: string; mediaId: string; keyShift: number; guideLevel?: number | null; dropId?: string }
	// SERVER-OWNED, like `status`: the TV reported the playing song failed. The turn goes `picking` in the SAME slot.
	| { op: 'play-failed'; id: string }
	// "Try again" (OWNER ONLY): a `picking` turn's same song, back in the line. Nothing moves: the turn's slot is
	// already earlier than anyone waiting, which is why it kept it.
	| { op: 'turn.retry'; id: string }
	| TurnMomentQueueOp
	| DuetQueueOp
	| { op: 'status'; id: string; status: EntryStatus };

/** Duets (D-07). `expiresAt` and `by` are the SERVER's (its clock, the sender's session): the hub overwrites a client's.
 *  `duet.expire` is server-owned: an invite past its 2 min, or whose turn reached On deck. */
export type DuetQueueOp =
	| { op: 'duet.invite'; id: string; to: string; expiresAt: string }
	// Someone else's turn: `by` (the sender) asks to sing it with its singer, who answers with accept or decline.
	| { op: 'duet.ask'; id: string; by: string; expiresAt: string }
	| { op: 'duet.open'; id: string }
	| { op: 'duet.accept'; id: string; by: string }
	| { op: 'duet.decline'; id: string }
	| { op: 'duet.leave'; id: string; by: string }
	| { op: 'duet.expire'; id: string };

/** The turn moment (D-37). `turn.ready` is ABSOLUTE, like `turn.for-room`. Step out and in act on every turn of
 *  `singerId`, the SERVER's (the sender's session), and `at` is the server's clock. */
export type TurnMomentQueueOp =
	| { op: 'turn.ready'; id: string; ready: boolean }
	| { op: 'line.step-out'; singerId: string; at: number }
	| { op: 'line.step-in'; singerId: string };

/** Ops that move a turn or change its song clear its "I'm ready" (D-37). */
const CLEARS_READY: ReadonlySet<QueueOp['op']> = new Set<QueueOp['op']>([
	'line.move-mine',
	'line.move',
	'line.play-next',
	'line.let-others-first',
	'line.swap',
	'turn.retry'
]);

/** `op` with the target's `ready` cleared first, when the op is one that moves the turn or changes its song. */
export function clearReady(entries: QueueEntry[], op: QueueOp): QueueEntry[] {
	if (!CLEARS_READY.has(op.op) || !('id' in op)) return entries;
	return entries.map((e) => (e.id === op.id && e.ready ? { ...e, ready: false } : e));
}

/** A turn that has spent this many `turn.retry` gets no Try again: only another song. Two plays, the first try plus
 *  one "Try this one again" (DL-BLD-69). SHARED so the phone offers exactly what the hub accepts. */
export const MAX_RETRIES = 1;

/** Can the singer Try again on this turn? Only a `picking` one, and only until it has spent `MAX_RETRIES`. */
export function canRetry(e: Pick<QueueEntry, 'status' | 'retries'>): boolean {
	return e.status === 'picking' && (e.retries ?? 0) < MAX_RETRIES;
}

export interface ClientCommand {
	clientOpId: string; // ULID — idempotency + reject routing
	op: QueueOp;
}

/** A NEW array sorted by `rotationSeq`, identical on client and server. An unknown id is a no-op, which is
 *  what makes replay idempotent. */
export function applyOp(entries: QueueEntry[], op: QueueOp): QueueEntry[] {
	let next: QueueEntry[];
	switch (op.op) {
		case 'line.add':
			// Match by id updates in place (the originator already had the optimistic row); else insert.
			next = entries.some((e) => e.id === op.entry.id)
				? entries.map((e) => (e.id === op.entry.id ? op.entry : e))
				: [...entries, op.entry];
			break;
		case 'line.remove':
			next = entries.filter((e) => e.id !== op.id);
			break;
		case 'line.move-mine':
			next = entries.map((e) => (e.id === op.id ? { ...e, rotationSeq: op.toSeq } : e));
			break;
		case 'line.move':
			// A raw-seq fallback: the real path is `applyAndReseq` -> `moveToIndex`, so a direct caller here
			// gets a raw index the next renumber overwrites.
			next = entries.map((e) => (e.id === op.id ? { ...e, rotationSeq: op.toIdx } : e));
			break;
		case 'line.play-next':
			// Same raw-seq fallback as `line.move`, to the front of the waiting line.
			next = entries.map((e) => (e.id === op.id ? { ...e, rotationSeq: -1 } : e));
			break;
		case 'line.swap': {
			// A WAITING turn only: the playing song's media is what the TV is decoding. A new song is a new chance, so a
			// `picking` turn goes back in the line and its retry count starts again. The SAME song is not a new chance:
			// on a `picking` turn it spends a retry, exactly as a Try again would, under the same limit (the hub's rule).
			const swaps = entries.some((e) => e.id === op.id && isWaiting(e));
			const kept = swaps && op.dropId ? entries.filter((e) => e.id !== op.dropId) : entries;
			next = kept.map((e) =>
				e.id === op.id && isWaiting(e)
					? {
							...e,
							status: 'queued' as const,
							mediaId: op.mediaId,
							keyShift: op.keyShift,
							guideLevel: op.guideLevel ?? null,
							retries: op.mediaId !== e.mediaId ? 0 : e.status === 'picking' ? (e.retries ?? 0) + 1 : e.retries
						}
					: e
			);
			break;
		}
		case 'status':
			// A turn that starts with an open call nobody took plays solo (D-07). An invite goes on stage with it and lives
			// through the intro, until the song really starts (player.ts `endInvite`, #5332 nit 16). A turn that ends
			// keeps only a joined duet.
			next = entries.map((e) => {
				if (e.id !== op.id) return e;
				const ask = e.duet && e.duet.state !== 'joined';
				const drop = ask && (op.status === 'playing' ? e.duet?.state === 'open' : !isWaiting(op));
				return drop ? { ...e, status: op.status, duet: null, partnerId: null } : { ...e, status: op.status };
			});
			break;
		case 'duet.invite':
			next = entries.map((e) =>
				e.id === op.id && isWaiting(e)
					? { ...e, duet: { state: 'invited' as const, to: op.to, expiresAt: op.expiresAt }, partnerId: null }
					: e
			);
			break;
		case 'duet.ask':
			// The same pending ask as an invite, the other way round: `by` asked, so the turn's singer answers (#4515).
			next = entries.map((e) =>
				e.id === op.id && isWaiting(e) && !e.duet
					? { ...e, duet: { state: 'invited' as const, to: op.by, expiresAt: op.expiresAt, asked: true as const } }
					: e
			);
			break;
		case 'duet.open':
			next = entries.map((e) =>
				e.id === op.id && isWaiting(e) ? { ...e, duet: { state: 'open' as const }, partnerId: null } : e
			);
			break;
		case 'duet.accept':
			// A waiting turn's ask, or the invite of the turn on stage before its song starts (#5332 nit 16).
			next = entries.map((e) =>
				e.id === op.id && e.duet && (isWaiting(e) || (e.status === 'playing' && e.duet.state === 'invited'))
					? { ...e, duet: { state: 'joined' as const }, partnerId: e.duet.asked ? (e.duet.to ?? op.by) : op.by }
					: e
			);
			break;
		case 'duet.decline':
		case 'duet.leave':
		case 'duet.expire':
			// Every ending is the same solo turn: the singer's from either side, the partner's own place untouched.
			next = entries.map((e) => (e.id === op.id ? { ...e, duet: null, partnerId: null } : e));
			break;
		case 'play-failed':
			next = entries.map((e) => (e.id === op.id ? { ...e, status: 'picking' as const } : e));
			break;
		case 'turn.retry':
			next = entries.map((e) =>
				e.id === op.id && e.status === 'picking'
					? { ...e, status: 'queued' as const, retries: (e.retries ?? 0) + 1 }
					: e
			);
			break;
		case 'turn.prefs':
			next = entries.map((e) => (e.id === op.id ? { ...e, keyShift: op.keyShift, guideLevel: op.guideLevel } : e));
			break;
		case 'turn.ready':
			// Nothing else moves: the order, the place and the ETA stay as they are (D-37).
			next = entries.map((e) => (e.id === op.id && isWaiting(e) ? { ...e, ready: op.ready } : e));
			break;
		case 'line.step-out':
			// Every turn of theirs in the line, never the one on stage: each keeps its song, prefs and stored slot.
			next = entries.map((e) => (e.singerId === op.singerId && inLine(e) ? { ...e, outAt: op.at, ready: false } : e));
			break;
		case 'line.step-in': {
			// Back at the END of the line, in the order they had: you never get your old place back (G-22).
			const end = Math.max(-1, ...entries.map((e) => e.rotationSeq)) + 1;
			const back = entries
				.filter((e) => e.singerId === op.singerId && isWaiting(e) && e.outAt)
				.sort((a, b) => a.rotationSeq - b.rotationSeq)
				.map((e) => e.id);
			next = entries.map((e) =>
				back.includes(e.id) ? { ...e, outAt: null, rotationSeq: end + back.indexOf(e.id) } : e
			);
			break;
		}
		case 'turn.for-room':
			// A WAITING turn only, as the hub rules: once the song starts, who it is for is what the TV already showed.
			next = entries.map((e) => (e.id === op.id && isWaiting(e) ? { ...e, forRoom: op.on } : e));
			break;
		case 'turn.surprise':
			// A WAITING turn only: a song that has started is no surprise any more.
			next = entries.map((e) => (e.id === op.id && isWaiting(e) ? { ...e, surprise: op.on } : e));
			break;
		case 'line.let-others-first':
			// Same raw-seq fallback as `line.move`; the real path is `applyAndReseq`.
			next = entries.map((e) => (e.id === op.id ? { ...e, rotationSeq: op.toIdx, deferred: true } : e));
			break;
	}
	return next.sort((a, b) => a.rotationSeq - b.rotationSeq);
}
