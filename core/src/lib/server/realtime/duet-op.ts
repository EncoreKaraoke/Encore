// Duets (03 D-07): who may send each DuetOp (DL-OWN-11) and what a joined partner may do on the turn (D-37).
// See docs/SERVER.md, the duet ops.

import { isWaiting, type DuetQueueOp, type EntryDuet, type QueueEntry } from '../../contract';
import type { RoomRead } from './hub';
import { inIntro } from './stage-room';
import { NOT_WAITING, notYours, refuse, unknownEntry, type Refusal } from './refusal';

/** R12: an unanswered invite plays solo after 2 minutes (G-28 `duet.invite.timeout` promises it). */
export const DUET_INVITE_MS = 2 * 60_000;

/** The refusal for an ask that is no longer live (expired, answered, already joined). */
export const DUET_GONE = 'that duet ask is over';
const duetGone: Refusal = refuse('stale', DUET_GONE);

/** The client-sendable duet ops; `duet.expire` is the server's own. */
export type DuetClientOp = Exclude<DuetQueueOp, { op: 'duet.expire' }>;

export type TurnRole = 'singer' | 'partner' | null;

/** The sender's part in the turn: its singer, its JOINED partner, or nobody. An invited partner is not one yet. */
export function turnRole(
	entry: Pick<QueueEntry, 'singerId' | 'partnerId' | 'duet'>,
	actorId: string | undefined
): TurnRole {
	if (!actorId) return null;
	if (entry.singerId === actorId) return 'singer';
	if (entry.duet?.state === 'joined' && entry.partnerId === actorId) return 'partner';
	return null;
}

export type TurnRight = 'key' | 'end' | 'ready' | 'start' | 'guide' | 'retry';

/** The D-07 / D-37 table: the partner shares the turn (Start, I'm ready, their own guide, a failed song's Try again or
 *  Pick another, G-25 §5) but the key and End song stay the singer's. shortcut: only `key`, `guide` and `retry` are
 *  wired (turn.prefs, turn.retry, a picking turn's line.swap); D-37's items wire `end`, `ready` and `start`. */
export function turnRight(kind: TurnRight, role: TurnRole): boolean {
	if (role === 'singer') return true;
	if (role === 'partner') return kind !== 'key' && kind !== 'end';
	return false;
}

/** Is `singerId` in the room (here or away)? With no roster to hand, the known singers stand in. */
function present(deps: RoomRead, singerId: string): boolean {
	if (deps.listOnline) return [...deps.listOnline(), ...(deps.listAway?.() ?? [])].includes(singerId);
	return deps.listSingers?.().some((s) => s.id === singerId) ?? false;
}

/** The invitee an invite (or a `line.add` partner ask) may name: another singer who is here, as the phone's Who with?
 *  lists them (`whoOf`): online, not away, and not singing now (#5332). */
export function inviteeRefusal(to: unknown, singerId: string, deps: RoomRead): Refusal | null {
	if (typeof to !== 'string' || !to) return refuse('bad_request', 'missing duet partner');
	if (to === singerId) return refuse('bad_request', 'you cannot invite yourself');
	if (!present(deps, to)) return refuse('bad_request', `unknown singer: ${to}`);
	if (deps.listOnline && !deps.listOnline().includes(to)) return refuse('stale', `${to} is away`);
	const live = deps.state.entries.find((e) => e.id === deps.state.playback.currentEntryId);
	if (live && (live.singerId === to || live.partnerId === to)) return refuse('stale', `${to} is singing now`);
	return null;
}

/** An invite still open at `nowMs`. */
export function inviteLive(duet: EntryDuet | null | undefined, nowMs: number): boolean {
	if (duet?.state !== 'invited') return false;
	const at = duet.expiresAt ? Date.parse(duet.expiresAt) : NaN;
	return !Number.isFinite(at) || at > nowMs;
}

/** A duet with one singer here and the other not, as the phones read it (`listOnline`). With neither here the intro's
 *  countdown still starts it (`player.ts`), so a phone asleep never stalls the room. */
export function partnerNotReady(deps: RoomRead, id: string): boolean {
	const e = deps.state.entries.find((x) => x.id === id);
	if (!e?.partnerId || !deps.listOnline) return false;
	const here = new Set(deps.listOnline());
	return here.has(e.singerId) !== here.has(e.partnerId);
}

/** The duet on stage in its intro, its partner not ready: G-24's plate, whose Sing it solo the singer may send. */
const heldForPartner = (deps: RoomRead, id: string): boolean =>
	deps.state.playback.currentEntryId === id && deps.state.playback.introUntil != null && partnerNotReady(deps, id);

/** The one gate for every client duet op. Null when the sender may, else the refusal. */
export function duetOpRefusal(op: DuetClientOp, deps: RoomRead): Refusal | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return unknownEntry(op.id);
	const actor = deps.actorSingerId;
	const now = deps.now?.() ?? Date.now();
	const duet = target.duet ?? null;
	switch (op.op) {
		case 'duet.invite':
		case 'duet.open':
			if (target.singerId !== actor) return notYours;
			if (!isWaiting(target)) return NOT_WAITING;
			// A joined duet is ended first (duet.leave), so an ask never silently drops the partner who said yes.
			if (duet?.state === 'joined') return duetGone;
			return op.op === 'duet.invite' ? inviteeRefusal(op.to, target.singerId, deps) : null;
		case 'duet.ask':
			// #4515: someone else's waiting turn with no ask on it yet (an open call is joined with accept instead).
			if (!actor || target.singerId === actor) return notYours;
			if (!isWaiting(target)) return NOT_WAITING;
			if (duet) return duetGone;
			// Its singer must be here to answer, and the one asking may not be singing now, as an invitee may not.
			return inviteeRefusal(actor, target.singerId, deps) ?? inviteeRefusal(target.singerId, actor, deps);
		case 'duet.accept':
		case 'duet.decline':
			if (duet?.state === 'invited') {
				// An ask is answered by the turn's singer; an invite by the one invited.
				if ((duet.asked ? target.singerId : duet.to) !== actor) return notYours;
				// The turn on stage in its intro still waits on the answer: a yes makes it a duet before its song starts.
				return inviteLive(duet, now) && (isWaiting(target) || inIntro(deps, target.id)) ? null : duetGone;
			}
			if (duet?.state === 'open' && op.op === 'duet.accept') {
				if (target.singerId === actor) return notYours;
				return isWaiting(target) ? null : duetGone;
			}
			// The second accept of an open duet lands here: the first already made it 'joined'.
			if (duet?.state === 'joined' && target.singerId === actor) return notYours;
			return duetGone;
		case 'duet.leave': {
			const role = turnRole(target, actor);
			if (role === 'partner') return null;
			// The one who asked (#4515) may take the ask back before it's answered.
			if (duet?.state === 'invited' && duet.asked && duet.to === actor) return null;
			if (target.singerId !== actor) return notYours;
			// DL-BLD-62: once a partner said yes, only they end it ("I drop out"); the singer's "Sing it solo" is gone.
			// G-24's "Partner not ready" is the exception: the turn is on stage and that partner isn't here (#5162).
			if (duet?.state === 'joined') return heldForPartner(deps, target.id) ? null : duetGone;
			return duet ? null : duetGone;
		}
	}
}
