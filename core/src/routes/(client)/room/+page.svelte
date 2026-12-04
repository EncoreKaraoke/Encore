<!-- C-01 Room settings: the host card (who can change things), then the area list that opens every Room settings
  page, inside the shared shell (C-04 §3.1). Ready for tonight stays open under any lock, so `control` is null.
  shortcut: the next step and the Ready for tonight checklist (`next-step`, `checks`) are H-03 and H-04's (#2068,
  #2069), which put them between the host card and the area list. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import HostCard from '$lib/client/room/HostCard.svelte';
	import HubAreas from '$lib/client/room/HubAreas.svelte';
	import { hostCardOf } from '$lib/client/room/hub';

	// The quiet host's countdown re-renders each minute (C-01 §5 host away).
	let nowMs = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => (nowMs = Date.now()), 60_000);
		return () => clearInterval(id);
	});
	const meId = $derived(party.me?.singerId);
	const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.singer.host;
	const view = $derived(hostCardOf(party.room?.host ?? null, meId, nameOf, nowMs));

	// "Ask Alex" (C-24's ask, D-40): a second ask inside 2 min is a 429 cooldown, shown as the same toast.
	async function ask(): Promise<void> {
		if (view.kind !== 'other') return;
		const res = await api.post('/api/room/host/ask', { control: view.ask });
		if (!res.ok && res.code !== 'cooldown') return void toast.fail(t.state.couldntSave);
		const what = view.ask === 'host' ? t.host.take.beingHost : t.room.hostCard.what(view.ask);
		toast.info(t.toast.host.asked(view.name, (meId && party.people.get(meId)?.firstName) || t.state.someone, what));
	}
</script>

<RoomShell title={t.room.hub.title} titleSplit={t.room.hub.titleSplit} back="/you" control={null} screen="C-01">
	<HostCard view={view} ontake={() => openSheet('', 'take-host')} onask={() => void ask()} />
	<HubAreas />
</RoomShell>
