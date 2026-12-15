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

/** A turn as its invite's answer reads it: a waiting one, or the one on stage (`party.now`). */
export type InviteTurn = Pick<Turn, 'id' | 'singer' | 'songId' | 'duet' | 'etaMin'>;

/** The turn `turnId` names: in the line, else on stage, which has no wait (#5332 nit 16). */
export function turnOrStage(
	turns: ReadonlyMap<string, Turn>,
	turnId: string | null | undefined,
	now: Now | null | undefined
): InviteTurn | undefined {
	const turn = turnId ? turns.get(turnId) : undefined;
	if (turn || !turnId || now?.turnId !== turnId) return turn;
	return { id: now.turnId, singer: now.singer, songId: now.songId, duet: now.duet ?? null, etaMin: null };
}

/** Who an invite on `turn` came from: its singer, or for an ask (#4515) the one who asked, its `to`. */
export const askerOf = (turn: Pick<Turn, 'singer' | 'duet'>): string =>
	(turn.duet?.asked ? turn.duet.to : undefined) ?? turn.singer.singerId;

/** The invite `turnId` names, while it is still yours to answer: invited, not run out, and to you, or an ask on your
 *  own turn (#4515). The one who asked never answers their own ask. The turn on stage's invite lives through its
 *  intro, until its singer's Start (#5332 nit 16), and is answered there as well. */
export function inviteFor(
	turns: ReadonlyMap<string, Turn>,
	turnId: string | null | undefined,
	meId: string | undefined,
	nowMs: number,
	now?: Now | null
): InviteTurn | null {
	const turn = turnOrStage(turns, turnId, now);
	if (!turn || !meId || turn.duet?.state !== 'invited') return null;
	if ((turn.duet.asked ? turn.singer.singerId : turn.duet.to) !== meId) return null;
	// Core takes an answer on stage only in the intro (`duet-op.ts`).
	if (!turns.has(turn.id) && now?.state !== 'intro') return null;
	const until = turn.duet.expiresAt ? Date.parse(turn.duet.expiresAt) : NaN;
	return Number.isFinite(until) && until <= nowMs ? null : turn;
}

/** #4515: the earliest turn in line with `songId` that you could ask to join: someone else's, with no duet on it yet
 *  and its singer here to answer and not singing now (core's `duet.ask` gate). The song sheet offers Sing with them
 *  before Add mine. */
export function askableTurn(
	order: readonly string[],
	turns: ReadonlyMap<string, Turn>,
	songId: string,
	meId: string | undefined,
	here: (singerId: string) => boolean,
	now?: Pick<Now, 'singer' | 'partner'> | null
): Turn | null {
	if (!meId) return null;
	const turn = order.map((id) => turns.get(id)).find((x) => x?.songId === songId && x.singer.singerId !== meId);
	if (!turn || turn.duet || !here(turn.singer.singerId)) return null;
	const s = turn.singer.singerId;
	return now && (now.singer.singerId === s || now.partner?.singerId === s) ? null : turn;
}

/** How close to its end core's own expiry may take an invite away (its timer, then the delta's trip), as C-25's. */
export const EXPIRY_SLACK_MS = 2_000;

/** An invite on screen that went away ran out (Not this time, the #3740 review) only when its turn `after` is still in
 *  the line and has gone solo, within `EXPIRY_SLACK_MS` of its end (core's `duet.expire`). A join, here or on your
 *  other phone, keeps its duet, and a removed turn is gone: neither ran out. One still invited past its end ran out
 *  too: core's `duet.expire` is on its way, and a re-render before the chip's next tick (a clock sample, any delta)
 *  drops it from `inviteFor` first (#5762). */
export const ranOutOf = (after: Pick<Turn, 'duet'> | undefined, endsAt: number, nowMs: number): boolean =>
	!!after && (after.duet ? after.duet.state === 'invited' && nowMs >= endsAt : nowMs >= endsAt - EXPIRY_SLACK_MS);

/** A refused `duet.accept`'s words (the #4980 ruling 4): the server's `stale` is the invite gone, which the sheet's
 *  "That invite ran out." says (`ranOut`), so no toast; another refusal keeps its own toast. */
export function acceptRefusal(code: string, ranOut: () => void): null | undefined {
	if (code !== 'stale') return undefined;
	ranOut();
	return null;
}

/** The newest invite waiting on you (the drawer's banner, G-20): the turn on stage's in its intro, then the line's. */
export function firstInvite(
	order: readonly string[],
	turns: ReadonlyMap<string, Turn>,
	meId: string | undefined,
	now?: Now | null
) {
	for (const id of [...(now ? [now.turnId] : []), ...order]) {
		const turn = inviteFor(turns, id, meId, Date.now(), now);
		if (turn) return turn;
	}
	return null;
}

type Asked = Pick<Turn, 'id' | 'singer' | 'songId' | 'duet' | 'partner'>;

/** The turns an ask of yours may be on: the line, then the turn on stage, whose intro may still bring a yes (#5584).
 *  Copied, as `watchedDuets` does, so a later change to the store's turn is a change seen. */
export function watchedAsks(line: readonly Asked[], now: Now | null | undefined): Asked[] {
	const onStage: Asked[] =
		now && !line.some((x) => x.id === now.turnId)
			? [{ id: now.turnId, singer: now.singer, songId: now.songId, duet: now.duet ?? null, partner: now.partner }]
			: [];
	return [...line, ...onStage].map((x) => ({
		id: x.id,
		singer: x.singer,
		songId: x.songId,
		duet: x.duet ? { ...x.duet } : null,
		partner: x.partner ? { singerId: x.partner.singerId } : null
	}));
}

/** #4515 on the asker's phone: the turns `pending` asks of yours were on that are now joined with you as the partner,
 *  so their singer said yes; and the asks of yours still pending, to watch next time. */
export function asksAnswered(
	pending: ReadonlySet<string>,
	turns: Iterable<Asked>,
	meId: string | undefined
): { yes: Asked[]; pending: Set<string> } {
	const yes: Asked[] = [];
	const still = new Set<string>();
	if (!meId) return { yes, pending: still };
	for (const turn of turns) {
		if (turn.duet?.state === 'invited' && turn.duet.asked && turn.duet.to === meId) still.add(turn.id);
		else if (pending.has(turn.id) && turn.duet?.state === 'joined' && turn.partner?.singerId === meId) yes.push(turn);
	}
	return { yes, pending: still };
}

export type DuetChange = { kind: 'in' | 'claimed'; partnerId: string } | null;

type Watched = Pick<Turn, 'id' | 'songId' | 'duet' | 'partner'>;

/** The turns whose duet the asker's phone watches: your waiting ones, then yours on stage, whose intro may still bring
 *  a yes (#5332 nit 16). Copied, so a later change to the store's turn is a change seen. */
export function watchedDuets(
	mine: readonly Watched[],
	now: Now | null | undefined,
	meId: string | undefined
): Watched[] {
	const onStage: Watched[] =
		now && meId && now.singer.singerId === meId && !mine.some((x) => x.id === now.turnId)
			? [{ id: now.turnId, songId: now.songId, duet: now.duet ?? null, partner: now.partner }]
			: [];
	return [...mine, ...onStage].map((x) => ({
		id: x.id,
		songId: x.songId,
		duet: x.duet ? { ...x.duet } : null,
		partner: x.partner ? { singerId: x.partner.singerId } : null
	}));
}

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
