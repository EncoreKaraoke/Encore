// The host card's "Ask Alex" (C-01, C-11; C-24's ask, D-40): a second ask inside 2 min is a 429 cooldown, shown as
// the same toast.
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { party } from '$lib/party/store.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import type { HostCardView } from './hub';

export async function askHost(view: HostCardView): Promise<void> {
	if (view.kind !== 'other') return;
	const res = await api.post('/api/room/host/ask', { control: view.ask });
	if (!res.ok && res.code !== 'cooldown') return void toast.fail(t.state.couldntSave);
	const what = view.ask === 'host' ? t.host.take.beingHost : t.room.hostCard.what(view.ask);
	const meId = party.me?.singerId;
	toast.info(t.toast.host.asked(view.name, (meId && party.people.get(meId)?.firstName) || t.state.someone, what));
}
