// Cheers to the song on stage (D-06, NEW-01, NEW-08): one react op carrying `n`, the count the server's. Now's row and
// the Cheers picker both send through here; a refusal is silent (G-27 §5, #4972).
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import type { SentCheer } from '$lib/party/types';
import { ops } from '$lib/client/shell/session';
import { toast } from '$lib/components/enc/toast/toast';
import { cheerLabel } from './cheer-row';
import { cheerRefusal } from './cheer-stream.svelte';
import { cheerTarget } from './useCheerStream.svelte';

/** Sends `n` of `c`. Only the picker's one-tap send toasts "Sent" (it closes back to Now); a streamed cheer would
 *  toast 8 times a second (cheers.md §4). A streamed batch goes to the song it was pressed for, even once the next
 *  is on (#6285). False with nothing to send it to. */
export function sendCheer(c: SentCheer, n = 1, opts: { toast?: boolean } = {}): boolean {
	const turnId = cheerTarget() ?? party.now?.turnId;
	if (!turnId) return false;
	ops()?.run({ op: 'react', turnId, ...c, n }, { refusalCopy: cheerRefusal });
	if (opts.toast) toast.info(t.cheer.sent(cheerLabel(c)));
	return true;
}
