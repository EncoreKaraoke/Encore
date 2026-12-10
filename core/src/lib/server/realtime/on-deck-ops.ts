// The singer's own entry ops: the two the on-deck card sends, and "Try again" on a `picking` turn (proposal 11, D-11).
// OWNER ONLY, unlike `line.remove`/`line.move`, which someone else may send with `canRoom('line')`: a preset is the
// singer's own voice, "Not yet" spends the singer's own turn, and Try again spends the singer's own retry.
// Values are REJECTED, never clamped: a server-side rewrite would desync the sender's optimistic copy.
// Wait a turn has no limit (G-22 §6, the #5331 ruling): `deferred` only records that it was used; it is server-owned,
// and the hub strips it from a client add.

import { MAX_KEY_SHIFT, canRetry, clampGuideLevel, inLine, isWaiting, type QueueOp } from '../../contract';
import type { HubDeps } from './hub';
import { turnRight, turnRole } from './duet-op';
import { NOT_WAITING, refuse, unknownEntry, type Refusal } from './refusal';

export type OnDeckOp = Extract<QueueOp, { op: 'turn.prefs' | 'line.let-others-first' | 'turn.retry' }>;

/** The refusal an owner-only op gets from anyone else. */
export const NOT_YOURS = 'only the singer can change this entry';
export const notYours: Refusal = refuse('not_yours', NOT_YOURS);
export const FAILED_TWICE: Refusal = refuse('bad_request', 'this song failed twice; pick another');

/** "Not yet" with nobody behind to let through (line-cmd.ts sends it): the D-01 wire calls it `stale`. */
export const NOBODY_BEHIND = -1;

/** Shared with the `line.add` arm, which may carry a remembered key. `undefined` is "no preset" and always valid. */
export function entryPrefsRefusal(p: { keyShift?: unknown; guideLevel?: unknown }): Refusal | null {
	const { keyShift, guideLevel } = p;
	if (keyShift !== undefined && !(Number.isInteger(keyShift) && Math.abs(keyShift as number) <= MAX_KEY_SHIFT))
		return refuse('bad_request', `invalid keyShift: ${String(keyShift)}`);
	if (
		guideLevel !== undefined &&
		guideLevel !== null &&
		(typeof guideLevel !== 'number' || clampGuideLevel(guideLevel) !== guideLevel)
	)
		return refuse('bad_request', `invalid guideLevel: ${String(guideLevel)}`);
	return null;
}

export function onDeckOpRefusal(op: OnDeckOp, deps: HubDeps): Refusal | null {
	const target = deps.state.entries.find((e) => e.id === op.id);
	if (!target) return unknownEntry(op.id);
	// A joined duet partner sets their own guide here, never the key (D-07): the turn's one guideLevel, unchanged key.
	const role = turnRole(target, deps.actorSingerId);
	const keyKept = op.op === 'turn.prefs' && op.keyShift === (target.keyShift ?? 0);
	const partnerGuide = op.op === 'turn.prefs' && turnRight('guide', role) && (keyKept || turnRight('key', role));
	// #5132: a failed duet's Try again is either singer's; the first op wins (G-25 §5).
	const partnerRetry = op.op === 'turn.retry' && turnRight('retry', role);
	// D-37's table: the partner's Move us later once the song has started is too late (`stale`), not someone else's.
	const partnerLate = op.op === 'line.let-others-first' && role === 'partner' && !isWaiting(target);
	if (partnerLate) return NOT_WAITING;
	if (role !== 'singer' && !partnerGuide && !partnerRetry) return notYours;
	// A playing song's key is the `key` player command's; a preset on it would never apply.
	if (!isWaiting(target)) return NOT_WAITING;
	if (op.op === 'turn.prefs') {
		// Both REQUIRED here: the op is absolute, and an absent field would read as "reset" on apply.
		if (op.keyShift === undefined || op.guideLevel === undefined)
			return refuse('bad_request', 'missing keyShift or guideLevel');
		return entryPrefsRefusal(op);
	}
	if (op.op === 'turn.retry') {
		if (target.status !== 'picking') return refuse('stale', 'this turn is not held');
		// Moves nothing: the turn's slot was always ahead, so it plays straight after the current song, ahead of whoever
		// is On deck, who is told so (`deckBumpStep`'s notice).
		return canRetry(target) ? null : FAILED_TWICE;
	}
	// The line as the reducer reads `toIdx` in: a stepped-out turn has no place in it, nor a Not yet to spend (#4848).
	const queued = deps.state.entries.filter(inLine).sort((a, b) => a.rotationSeq - b.rotationSeq);
	const from = queued.findIndex((e) => e.id === op.id);
	if (from === -1) return NOT_WAITING;
	// Strictly BACK and strictly inside the list: with nobody behind there is nobody to let go first.
	if (!Number.isInteger(op.toIdx) || op.toIdx <= from || op.toIdx >= queued.length)
		return refuse(op.toIdx === NOBODY_BEHIND ? 'stale' : 'bad_request', `invalid toIdx: ${String(op.toIdx)}`);
	// The entry let through must be someone else's: letting your own next pick through lets nobody go first.
	if (queued[op.toIdx]!.singerId === target.singerId) return refuse('bad_request', 'that is your own song');
	return null;
}
