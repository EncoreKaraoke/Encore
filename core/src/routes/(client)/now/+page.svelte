<!-- ENC-NGNOW-001: on a phone `/now` is Now, the page the mini-player pushes. The canvas (37.5em and up) keeps today's: loaded
  cold it opens the drawer at the song card (AR-33) over Discover (#2838), which becomes the side panel. The drawer's
  own shallow `/now` never loads this. -->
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
