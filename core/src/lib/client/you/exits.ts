// G-37's ways off the room, shared by Profile's Leave and You's Log out and Delete your history.
// See docs/FRONTEND.md#leave-log-out-delete-history-g-37.
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { party } from '$lib/party/store.svelte';
import { forgetThisPhone } from '$lib/client/playlists/cache';
import { finishMoment } from '$lib/client/shell/history.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import Check from '$lib/components/enc/icons/Check.svelte';
import { announceSession } from '$lib/session-channel';
import { leaveOutcome } from './leave';

/** Off the room: this phone forgets them and goes to /join (AR-30: Back never reaches /you with it again). */
export async function toJoin(code: string | undefined): Promise<void> {
	// Their playlist copies go with them, before the next guest on this phone can read them (#2645 review).
	forgetThisPhone();
	// G-02's Back goes to the room's G-01.
	await goto(resolve('/join'), { replaceState: true, ...(code ? { state: { left: code } } : {}) });
	// #996: this phone's other tabs hear it at once (`session.ts` asks the guard again). After the move, so this
	// tab's own ask can't race it.
	announceSession();
}

/** Leave the room, through the server and never queued offline (AR-23). */
export async function leaveRoom(): Promise<void> {
	// Read before the request: the leave can clear the room from `party` before it returns.
	const code = party.room?.code;
	if (leaveOutcome(await api.post('/api/room/leave')) === 'ended') {
		// The night ended while this phone slept: S-07, not a dead-end Couldn't save (#4976).
		await finishMoment('/ended');
		announceSession();
		return;
	}
	await toJoin(code);
	// After the move, so /join's toaster shows it at the top (C-TST-01).
	toast.info(t.toast.you.left, { icon: Check });
}
