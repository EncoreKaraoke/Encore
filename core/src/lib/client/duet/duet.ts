// G-28 Sing together's rules, from the store alone: who you can ask, the invite you can answer, and what a change to
// one of your own duets says on your phone.
import type { DuetAsk, Now, Person, Turn } from '$lib/contract';

/** The pick: the open call, someone's singer id, or nothing yet. */
export type DuetPick = 'open' | string | null;

/** Everyone here you could sing with, in the room's order: not you, nor anyone singing now (R4A-14). */
export function whoOf(people: Iterable<Person>, meId: string | undefined, now: Pick<Now, 'singer' | 'partner'> | null) {
	const singing = new Set([now?.singer.singerId, now?.partner?.singerId]);
	return [...people].filter((p) => p.here && p.singerId !== meId && !singing.has(p.singerId));
}

/** The `line.add` partner ask a pick makes. */
export const askOf = (pick: Exclude<DuetPick, null>): DuetAsk =>
	pick === 'open' ? { kind: 'open' } : { kind: 'invite', to: pick };

/** The invite `turnId` names, while it is still yours to answer: invited, to you, not run out. */
export function inviteFor(
	turns: ReadonlyMap<string, Turn>,
	turnId: string | null | undefined,
	meId: string | undefined,
	nowMs: number
): Turn | null {
	const turn = turnId ? turns.get(turnId) : undefined;
	if (!turn || !meId || turn.duet?.state !== 'invited' || turn.duet.to !== meId) return null;
	const until = turn.duet.expiresAt ? Date.parse(turn.duet.expiresAt) : NaN;
	return Number.isFinite(until) && until <= nowMs ? null : turn;
}

/** How close to its end core's own expiry may take an invite away (its timer, then the delta's trip), as C-25's. */
export const EXPIRY_SLACK_MS = 2_000;

/** An invite on screen that went away ran out (Not this time, the #3740 review) only when its turn `after` is still in
 *  the line and has gone solo, within `EXPIRY_SLACK_MS` of its end (core's `duet.expire`). A join, here or on your
 *  other phone, keeps its duet, and a removed turn is gone: neither ran out. */
export const ranOutOf = (after: Pick<Turn, 'duet'> | undefined, endsAt: number, nowMs: number): boolean =>
	!!after && !after.duet && nowMs >= endsAt - EXPIRY_SLACK_MS;

/** A refused `duet.accept`'s words (the #4980 ruling 4): the server's `stale` is the invite gone, which the sheet's
 *  "That invite ran out." says (`ranOut`), so no toast; another refusal keeps its own toast. */
export function acceptRefusal(code: string, ranOut: () => void): null | undefined {
	if (code !== 'stale') return undefined;
	ranOut();
	return null;
}

/** The newest invite waiting on you (the drawer's banner, G-20), first in the line's order. */
export function firstInvite(order: readonly string[], turns: ReadonlyMap<string, Turn>, meId: string | undefined) {
	for (const id of order) {
		const turn = inviteFor(turns, id, meId, Date.now());
		if (turn) return turn;
	}
	return null;
}

export type DuetChange = { kind: 'in' | 'claimed'; partnerId: string } | null;

/** Your own turn's duet moved on: an invite was accepted, or someone claimed your open call. A decline comes as the
 *  server's `notice.duetDeclined`, not here. */
export function duetChangeOf(
	before: Pick<Turn, 'duet'> | undefined,
	after: Pick<Turn, 'duet' | 'partner'>
): DuetChange {
	if (after.duet?.state !== 'joined' || !after.partner) return null;
	if (before?.duet?.state === 'invited') return { kind: 'in', partnerId: after.partner.singerId };
	if (before?.duet?.state === 'open') return { kind: 'claimed', partnerId: after.partner.singerId };
	return null;
}
