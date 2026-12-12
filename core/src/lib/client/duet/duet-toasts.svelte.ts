// G-28 §5 on the asker's phone: an invite accepted or an open duet claimed is read off your own turns as they change;
// a decline, an expiry and the invitee leaving all come as the server's `notice.duetDeclined` (D-07), whose toast
// offers Ask someone else.
import { untrack } from 'svelte';
import { t } from '$lib/copy';
import type { Turn } from '$lib/contract';
import type { RoomNotice } from '$lib/contract/socket';
import { party } from '$lib/party/store.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import { ops } from '$lib/client/shell/session';
import { openDuetSheet } from '$lib/client/shell/history.svelte';
import { reorderLine } from '$lib/client/drawer/line';
import { duetChangeOf, watchedDuets } from './duet';

const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.state.someone;
const titleOf = (songId: string) => party.songs.get(songId)?.title ?? '';

/** The (client) layout's watcher, once: each of your turns' duet, compared with the last one seen. */
export function useDuetToasts(): void {
	// Plain bookkeeping, never rendered: the last duet seen per turn.
	let seen: Record<string, Pick<Turn, 'duet'>> = {};
	$effect(() => {
		// Read here, tracked: the store patches a turn in place, so its duet changing re-runs this. The turn on stage too:
		// a yes in its intro is told like any other (#5332 nit 16).
		const mine = watchedDuets(
			party.myTurns.map((id) => party.turns.get(id)).filter((x): x is Turn => !!x),
			party.now,
			party.me?.singerId
		);
		untrack(() => {
			for (const turn of mine) {
				const change = duetChangeOf(seen[turn.id], turn);
				if (change?.kind === 'in') toast.info(t.toast.duet.inviteIn(nameOf(change.partnerId), titleOf(turn.songId)));
				if (change?.kind === 'claimed') toast.info(t.toast.duet.claimed(nameOf(change.partnerId)));
			}
			seen = Object.fromEntries(mine.map((x) => [x.id, { duet: x.duet }]));
		});
	});
}

/** `notice.duetDeclined` for one of your turns: "{name} said not this time." with Ask someone else, which takes the
 *  solo pick out and opens Sing together again for the song (§6). True when it was one. */
export function declinedToast(n: RoomNotice, mine: ReadonlyMap<string, string>): boolean {
	if (n.key !== 'notice.duetDeclined' || !n.turnId) return false;
	const songId = mine.get(n.turnId);
	if (!songId) return false;
	const turnId = n.turnId;
	// Only a pick still waiting is taken out (#5330): the turn on stage is the song being sung, never removed.
	const waiting = () => party.turns.has(turnId) && party.now?.turnId !== turnId;
	const line = t.toast.duet.declined(nameOf(n.by.singerId));
	if (!waiting()) {
		toast.info(line);
		return true;
	}
	toast.action(line, {
		label: t.duet.askElse,
		onaction: () => {
			if (!waiting()) return;
			// Out of your songs at once (DL-BLD-193): a pick made before the server answers is a new one, never this turn
			// read as "Already in your songs". Someone else removing it first (`stale`) is what was asked.
			ops()?.run(
				{ op: 'line.remove', turnId },
				{
					apply: reorderLine(
						party,
						party.lineOrder.filter((id) => id !== turnId),
						[turnId]
					),
					refusalCopy: (code) => (code === 'stale' ? null : undefined)
				}
			);
			openDuetSheet(songId, true);
		}
	});
	return true;
}
