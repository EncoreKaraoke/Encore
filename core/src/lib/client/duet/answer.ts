// G-28's two answers to a duet invite, shared by the invite sheet and the wide Line's invite (ENC-NGW-005).
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { durations } from '$lib/design/tokens';
import { toast } from '$lib/components/enc/toast/toast';
import { ops } from '$lib/client/shell/session';
import { lineSpotOf } from '$lib/client/turn/waiting';
import { acceptRefusal, inviteFor } from './duet';

/** Declines held for their toast's Undo, by turn; a yes from a reopened sheet or the Line cancels it. */
// Plain bookkeeping, never rendered.
const held: Record<string, ReturnType<typeof setTimeout>> = {};
function release(turnId: string): void {
	clearTimeout(held[turnId]);
	delete held[turnId];
}

/** #5134: round 2 on has no server place (D-25); the line's index stands in, never "1st". */
export const spotOf = (turnId: string) => lineSpotOf(party.lineOrder, party.turns, turnId) ?? 1;

/** Sing with: `duet.accept`, taking back a no held from a moment ago. `stale` (it ran out on the way) is `onExpired`,
 *  with no toast; another refusal toasts. */
export function acceptInvite(
	turnId: string,
	title: string,
	who: string,
	on: { expired: () => void; settled: (ok: boolean) => void }
): void {
	release(turnId);
	ops()?.run(
		{ op: 'duet.accept', turnId },
		{
			// Read on the ack: the place the duet now has in the line.
			message: () =>
				party.now?.turnId === turnId ? t.toast.duet.yesNow(who) : t.toast.duet.yes(title, who, spotOf(turnId)),
			refusalCopy: (code) => acceptRefusal(code, on.expired),
			onSettled: on.settled
		}
	);
}

/** Not this time: held on this phone while its toast shows, so Undo takes it back before the inviter hears it; then
 *  `duet.decline` goes (§6), unless the invite is gone by then (a yes since, or it ran out), which needs no answer. A
 *  phone closed in that window leaves it to run out, which reads the same. */
export function declineInvite(
	turnId: string,
	name: string,
	on: { undone?: () => void; settled?: (ok: boolean) => void } = {}
): void {
	release(turnId);
	held[turnId] = setTimeout(() => {
		delete held[turnId];
		// Gone already (a yes since, or it ran out): nothing to say no to.
		if (!inviteFor(party.turns, turnId, party.me?.singerId, party.serverNow(), party.now)) return on.settled?.(true);
		const sent = ops()?.run({ op: 'duet.decline', turnId }, { onSettled: (ok) => on.settled?.(ok) });
		if (!sent) on.settled?.(false);
	}, durations.toast);
	toast.undo(t.toast.duet.toldNo(name), {
		kind: 'local',
		run: () => {
			release(turnId);
			on.undone?.();
		},
		offline: true
	});
}
