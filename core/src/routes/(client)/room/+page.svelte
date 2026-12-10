<!-- C-01 Room settings: the host card (who can change things), Ready for tonight (H-03 before the party, H-04 once
  it's on: the next step and the checks), then the area list that opens every Room settings page, inside the shared
  shell (C-04 §3.1). Ready for tonight stays open under any lock, so `control` is null; it waits offline itself (Hide
  on my phone still works), so only the host card and the area list sit in an offline fieldset. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import HostCard from '$lib/client/room/HostCard.svelte';
	import HubAreas from '$lib/client/room/HubAreas.svelte';
	import ReadyTonight from '$lib/client/room/ReadyTonight.svelte';
	import { hostCardOf } from '$lib/client/room/hub';
	import { askHost } from '$lib/client/room/ask-host';
	import { startParty } from '$lib/client/room/check-actions';

	// The quiet host's countdown re-renders each minute (C-01 §5 host away), on core's clock as `opensAt` is (#3903).
	// Read here too, so it reads again when the first heartbeat sets core's clock (`serverNow` tracks the offset).
	let nowMs = $state(party.serverNow());
	$effect(() => {
		nowMs = party.serverNow();
		const id = setInterval(() => (nowMs = party.serverNow()), 60_000);
		return () => clearInterval(id);
	});
	// And at `opensAt` itself: the card reads "nothing locked" as the locks lift, not up to a minute later (#5026).
	$effect(() => {
		const at = party.room?.host?.away?.opensAt;
		const ms = at ? Date.parse(at) - party.serverNow() : 0;
		if (!(ms > 0)) return;
		const id = setTimeout(() => (nowMs = party.serverNow()), ms + 1);
		return () => clearTimeout(id);
	});
	const meId = $derived(party.me?.singerId);
	const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.singer.host;
	const view = $derived(hostCardOf(party.room?.host ?? null, meId, nameOf, nowMs));
	const offline = $derived(party.connection !== 'online');

	// Start the party (D-39): not optimistic, one request however fast the taps; then Discover.
	let starting = $state(false);
	async function start(): Promise<void> {
		if (starting || offline) return;
		starting = true;
		const result = await startParty();
		starting = false;
		if (result === 'ended') return void (await goto(resolve('/ended')));
		if (result === 'failed') return void toast.fail(t.state.couldntSave);
		toast.info(t.toast.party.started);
		await goto(resolve('/'));
	}
</script>

<RoomShell
	title={t.room.hub.title}
	titleSplit={t.room.hub.titleSplit}
	back="/you"
	control={null}
	screen="C-01"
	ownOffline
>
	<fieldset class="contents" disabled={offline}>
		<!-- No room yet is no answer about the host, not "No host" (#4935). -->
		{#if party.room}
			<HostCard view={view} ontake={() => openSheet('', 'take-host')} onask={() => void askHost(view)} />
		{/if}
	</fieldset>
	<ReadyTonight starting={starting} onstart={() => void start()} />
	<fieldset class="contents" disabled={offline}>
		<HubAreas />
	</fieldset>
</RoomShell>

<style>
	.contents {
		display: contents;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
</style>
