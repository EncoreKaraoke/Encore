// The host card's "Ask Alex" (C-01, C-11) and the locked page plate's (C-24 shape F; D-40): a second ask inside 2 min is a 429 cooldown, shown as
// the same toast.
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { party } from '$lib/party/store.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import type { RoomControl } from '$lib/contract';
import type { HostCardView } from './hub';

/** C-24's page plate asks about the page's own control. */
type PlateAsk = { kind: 'other'; name: string; ask: RoomControl | 'host' };

/** One ask at a time: a double tap sends one POST and shows one toast (#5127). */
let asking = false;

/** True once the host has the ask (a cooldown means they already do). `inRow`: Room settings' host row says
 *  "Asked {Name}" itself (AT-SET-12), so there is no toast to repeat it. */
export async function askHost(view: HostCardView | PlateAsk, o: { inRow?: boolean } = {}): Promise<boolean> {
	if (view.kind !== 'other' || asking) return false;
	asking = true;
	const res = await api.post('/api/room/host/ask', { control: view.ask }).finally(() => (asking = false));
	if (!res.ok && res.code !== 'cooldown') {
		toast.fail(t.state.couldntSave);
		return false;
	}
	if (o.inRow) return true;
	const what = view.ask === 'host' ? t.host.take.beingHost : t.room.hostCard.what(view.ask);
	const meId = party.me?.singerId;
	toast.info(t.toast.host.asked(view.name, (meId && party.people.get(meId)?.firstName) || t.state.someone, what));
	return true;
}
