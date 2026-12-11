// An unanswered duet invite plays solo after 2 minutes (R12), or once its turn MOVES ONTO On deck, whichever is first
// (D-07). An invite made on a turn already On deck keeps its 2 minutes: a short line is the common duet setup, and
// ending it at once would blame an invitee who never saw it. Swept wherever time or the line moves (player.ts
// `emitNowPlaying`) and by one timer per invite at its expiry.

import type { DuetQueueOp, QueueEntry } from '../../contract';
import { heldOnDeck } from '../rotation';
import { QUEUE_CHANGED, orderingOf, type HubDeps } from './hub';

/** One invite, told apart from a later invite on the same turn by its expiry. */
const inviteKey = (e: QueueEntry) => `${e.id}|${e.duet?.expiresAt ?? ''}`;

/** The `duet.expire` ops due at `nowMs`: invites past `expiresAt`, or whose turn is `onDeckId` and that were seen
 *  waiting before it got there (`waitedOffDeck`, by `inviteKey`). Only an invite expires; an open call stays open
 *  until the turn starts, which clears it (`applyOp`'s `status`). */
export function expireDuets(
	entries: readonly QueueEntry[],
	nowMs: number,
	onDeckId: string | null,
	waitedOffDeck: ReadonlySet<string> = new Set()
): Extract<DuetQueueOp, { op: 'duet.expire' }>[] {
	return entries
		.filter((e) => {
			if (e.duet?.state !== 'invited') return false;
			const at = e.duet.expiresAt ? Date.parse(e.duet.expiresAt) : NaN;
			return (e.id === onDeckId && waitedOffDeck.has(inviteKey(e))) || (Number.isFinite(at) && at <= nowMs);
		})
		.map((e) => ({ op: 'duet.expire', id: e.id }));
}

/** Per room state: the invites a timer is already armed for, and the invites seen waiting while NOT On deck.
 *  shortcut: in memory, so after a reboot an invite On deck keeps its 2 minutes; persist it if that ever matters. */
const armed = new WeakMap<object, Map<string, string>>();
const offDeck = new WeakMap<object, Set<string>>();

const defaultTimer = (ms: number, run: () => void) => void setTimeout(run, ms).unref?.();

/** Expire what is due, telling each inviter in the one D-07 sentence, then arm a timer for every invite still open. */
export function sweepDuets(deps: HubDeps): void {
	const { state } = deps;
	const now = deps.now?.() ?? Date.now();
	const entries = state.entries;
	if (!entries.some((e) => e.duet?.state === 'invited')) {
		armed.delete(state);
		offDeck.delete(state);
		return;
	}
	const held = heldOnDeck(entries, deps.mediaById, orderingOf(deps), deps.listAway?.() ?? [])?.id ?? null;
	let waited = offDeck.get(state);
	if (!waited) offDeck.set(state, (waited = new Set()));
	const due = expireDuets(entries, now, held, waited);
	for (const op of due) {
		const entry = entries.find((e) => e.id === op.id)!;
		state.applyQueueOp(op);
		tellInviter(deps, entry, now);
	}
	if (due.length) deps.publish(QUEUE_CHANGED);
	// Remember what is waiting off On deck NOW, so the move onto it ends the invite; forget what is gone.
	const live = new Set<string>();
	for (const e of state.entries) {
		if (e.duet?.state !== 'invited') continue;
		live.add(inviteKey(e));
		if (e.id !== held) waited.add(inviteKey(e));
	}
	for (const k of waited) if (!live.has(k)) waited.delete(k);
	arm(deps, now);
}

/** The one D-07 sentence to the inviter ("{name} said not this time"): no reason, whatever ended the invite, a turn
 *  whose song starts with it unanswered included (DL-BLD-61; `player.ts endInvite` calls it there). The 2 minutes run
 *  on for the turn on stage in its intro (#5332 nit 16): `arm` reads every invited entry, whatever its status. */
export function tellInviter(deps: HubDeps, entry: QueueEntry, now: number): void {
	if (entry.duet?.state !== 'invited' || !entry.duet.to) return;
	// An ask (#4515) runs the other way: the one who asked hears that the singer didn't answer.
	const [to, by] = entry.duet.asked ? [entry.duet.to, entry.singerId] : [entry.singerId, entry.duet.to];
	deps.noticeTo?.(to, {
		key: 'notice.duetDeclined',
		by: { singerId: by },
		turnId: entry.id,
		at: new Date(now).toISOString()
	});
}

function arm(deps: HubDeps, now: number): void {
	let mine = armed.get(deps.state);
	if (!mine) armed.set(deps.state, (mine = new Map()));
	const live = new Set<string>();
	for (const e of deps.state.entries) {
		const at = e.duet?.state === 'invited' ? e.duet.expiresAt : undefined;
		if (!at) continue;
		live.add(e.id);
		// Keyed by the expiry too: a fresh invite on the same turn needs its own timer.
		if (mine.get(e.id) === at) continue;
		mine.set(e.id, at);
		// One ms past the expiry, so the sweep it runs reads the invite as due.
		(deps.setTimer ?? defaultTimer)(Math.max(0, Date.parse(at) - now) + 1, () => sweepDuets(deps));
	}
	for (const id of mine.keys()) if (!live.has(id)) mine.delete(id);
}
