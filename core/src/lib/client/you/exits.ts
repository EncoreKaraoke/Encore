// G-37's ways off the room, each asked in its row (NG-069): Profile's Leave, and Account's Log out on this phone and
// Delete your history. See docs/FRONTEND.md#leave-log-out-delete-history-g-37.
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
import { here } from '$lib/client/wide/here';
import { leaveOutcome } from './leave';
import { nightsDeleted } from './nights';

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

/** A kept phone's D-35 write, never queued offline (AR-23). False when the phone was no longer in the room: it goes to
 *  /join as Leave does, not to a Couldn't save that can never succeed (#5369). Any other refusal is thrown. */
async function keptWrite(path: string): Promise<boolean> {
	const code = party.room?.code;
	const res = await api.delete(path, {});
	if (res.ok) return true;
	if (res.code !== 'not_joined') throw res;
	await toJoin(code);
	return false;
}

/** Account's Log out on this phone: this phone forgets you; your playlists' copies go and Account reads Tonight (§5). */
export async function logOut(): Promise<void> {
	if (!(await keptWrite('/api/me/session'))) return;
	forgetThisPhone();
	party.applyDelta({ type: 'me.patch', patch: { kept: false, hasLogin: false } });
	toast.info(here(t.toast.you.loggedOut), { icon: Check });
}

/** Account's Delete your history: the nights go; the count G-33 shares is told. */
export async function deleteHistory(): Promise<void> {
	if (!(await keptWrite('/api/me/history'))) return;
	if (party.me) nightsDeleted(party.me.singerId);
	toast.info(t.toast.you.historyDeleted, { icon: Check });
}

/** An in-row confirm's refusal as its toast: Too many tries, else Couldn't save. */
export function refused(e: unknown): void {
	const code = (e as { code?: string } | null)?.code;
	toast.fail(code === 'rate_limited' ? t.errors.rate_limited : t.state.couldntSave);
}
