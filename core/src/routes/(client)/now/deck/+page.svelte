<!-- G-23 (DL-BLD-205): `/now/deck` loaded cold. On the canvas, the side panel on On deck over Discover, as `/now`
  does; on a phone, Now, which leads with your next turn (ENC-NGNOW-004, ENC-NGBE-090). -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
	import Discover from '$lib/client/discover/Discover.svelte';
	import NowPage from '$lib/client/now/NowPage.svelte';
	import { layout } from '$lib/client/layout.svelte';

	let { data } = $props();
</script>

{#if layout.canvas}
	<Discover lists={data.lists} first={data.first} />
	<ColdDrawer at="deck" />
{:else}
	<NowPage />
{/if}
