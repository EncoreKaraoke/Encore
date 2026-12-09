<!-- (moment) (01 §3, AR-09, AR-09a): no chrome; the same PartyClient as (client), the banner slot, and a Toaster at
  the top (S-05 §3), clear of the thumb zone. /turn mounts its own NowBar. While the box is starting, S-09 shows in
  the page's place at the same URL. -->
<script lang="ts">
	import '../../phone.css';
	import EncShell from '$lib/client/shell/EncShell.svelte';
	import WakingRoom from '$lib/client/moment/WakingRoom.svelte';
	import { party } from '$lib/party/store.svelte';
	import { useLandedUrl } from '$lib/client/shell/history.svelte';
	import { useBuildReload } from '$lib/client/shell/build-reload';

	let { data, children } = $props();
	useLandedUrl();
	useBuildReload();
</script>

<EncShell toaster="top">
	{#if data.starting || party.starting}<WakingRoom />{:else}{@render children()}{/if}
</EncShell>
