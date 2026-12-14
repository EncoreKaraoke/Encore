// #5279: Take host on Room with nobody else here. There is no one to warn and nothing to lose, so it takes host at
// once, toasts with Undo, and the page stays put. Otherwise, or offline, C-22's sheet asks first.
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import { openSheet } from '$lib/client/shell/history.svelte';
import { aloneHere, takeHost, undoTakeHost } from '$lib/client/host/take-host';

export async function takeHostHere(): Promise<void> {
	const alone = aloneHere(!!party.room?.host, party.here, party.me?.singerId);
	if (!alone || party.connection !== 'online') return openSheet('', 'take-host');
	const out = await takeHost();
	if (out.kind === 'taken') return openSheet('', 'take-host');
	if (out.kind === 'failed') return void toast.fail(t.state.couldntSave);
	toast.undo(t.host.take.youTitle, {
		kind: 'local',
		run: () => void undoTakeHost().then((ok) => ok || toast.fail(t.state.couldntSave))
	});
}
