<!-- ENC-NGNOW-001: on a phone `/now` is Now, the page the mini-player pushes. On the canvas (37.5em and up), loaded cold
  it is Now in place over Discover (ENC-NGW-003, #6040); closing it gives the entry to home. `?room=1` is the Room
  sheet over Discover there. The drawer's own shallow `/now` never loads this. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
	import Discover from '$lib/client/discover/Discover.svelte';
	import NowPage from '$lib/client/now/NowPage.svelte';
	import { layout } from '$lib/client/layout.svelte';

	let { data } = $props();
</script>

{#if layout.canvas}
	<Discover lists={data.lists} first={data.first} />
	<ColdDrawer at="song" />
{:else}
	<NowPage />
	<!-- `/now?room=1` (H-05): the Room sheet over Now. -->
	<ColdDrawer at="song" page />
{/if}
