// An unanswered duet invite plays solo after 2 minutes (R12) or once its turn is On deck, whichever is first (D-07).
// Swept wherever time or the line moves (player.ts `emitNowPlaying`) and by one timer per invite at its expiry.

import type { DuetQueueOp, QueueEntry, ServerEvent } from '../../contract';
import { heldOnDeck } from '../rotation';
import { mediaFor, orderingOf, type HubDeps } from './hub';

/** The `duet.expire` ops due at `nowMs`: invites past `expiresAt`, or whose turn is `onDeckId`. Only an invite expires;
 *  an open call stays open until the turn starts, which clears it (`applyOp`'s `status`). */
export function expireDuets(
	entries: readonly QueueEntry[],
	nowMs: number,
	onDeckId: string | null
): Extract<DuetQueueOp, { op: 'duet.expire' }>[] {
	return entries
		.filter((e) => {
			if (e.duet?.state !== 'invited') return false;
			const at = e.duet.expiresAt ? Date.parse(e.duet.expiresAt) : NaN;
			return e.id === onDeckId || (Number.isFinite(at) && at <= nowMs);
		})
		.map((e) => ({ op: 'duet.expire', id: e.id }));
}

/** The invites a timer is already armed for, per room state, so each gets one. */
const armed = new WeakMap<object, Map<string, string>>();

const defaultTimer = (ms: number, run: () => void) => void setTimeout(run, ms).unref?.();

/** Expire what is due, telling each inviter in the one D-07 sentence, then arm a timer for every invite still open. */
export function sweepDuets(deps: HubDeps): void {
	const { state } = deps;
	const now = deps.now?.() ?? Date.now();
	const entries = state.entries;
	if (!entries.some((e) => e.duet?.state === 'invited')) return void armed.delete(state);
	const held = heldOnDeck(entries, deps.mediaById, orderingOf(deps), deps.listAway?.() ?? []);
	const due = expireDuets(entries, now, held?.id ?? null);
	for (const op of due) {
		const entry = entries.find((e) => e.id === op.id)!;
		state.applyQueueOp(op);
		tellInviter(deps, entry, now);
	}
	if (due.length) {
		const after = state.entries;
		deps.publish({
			type: 'queue:patch',
			patch: { rev: state.rev, ops: due, entries: after, media: mediaFor(after, deps) }
		} satisfies ServerEvent);
	}
	arm(deps, now);
}

/** The one D-07 sentence to the inviter ("{name} said not this time"): no reason, whatever ended the invite. */
function tellInviter(deps: HubDeps, entry: QueueEntry, now: number): void {
	if (entry.duet?.state !== 'invited' || !entry.duet.to) return;
	deps.noticeTo?.(entry.singerId, {
		key: 'notice.duetDeclined',
		by: { singerId: entry.duet.to },
		turnId: entry.id,
		at: new Date(now).toISOString()
	});
}

/** A turn starting with its invite unanswered (an idle room starts it at once) plays solo; its inviter is told,
 *  exactly as for an expiry. Call BEFORE the `status` op, which clears the ask. */
export function endInviteOnStart(deps: HubDeps, entry: QueueEntry): void {
	tellInviter(deps, entry, deps.now?.() ?? Date.now());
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
