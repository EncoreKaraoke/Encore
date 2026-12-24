// One cheer to the song on stage (D-06, NEW-01): one react op, the count the server's. Now's row and the Cheers picker
// both send through here; a refusal is silent (G-27 §5, #4972).
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import type { SentCheer } from '$lib/party/types';
import { ops } from '$lib/client/shell/session';
import { toast } from '$lib/components/enc/toast/toast';
import { buzzClap } from '$lib/client/turn/buzz.svelte';
import { cheerLabel } from './cheer-row';
import { cheerRefusal } from './useCheerCooldown.svelte';

/** Sends `c` and toasts "Sent". False with nothing on stage. */
export function sendCheer(c: SentCheer): boolean {
	if (!party.now) return false;
	if (c.kind === 'clap') buzzClap();
	ops()?.run({ op: 'react', turnId: party.now.turnId, ...c }, { refusalCopy: cheerRefusal });
	toast.info(t.cheer.sent(cheerLabel(c)));
	return true;
}
