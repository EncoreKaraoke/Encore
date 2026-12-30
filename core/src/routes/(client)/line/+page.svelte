<!-- G-18: `/line` loaded cold. On the canvas, the side panel at The line over Discover (#2838); on a phone, Now, which
  has the whole line (ENC-NGNOW-003, ENC-NGBE-090), with `?row=` its row sheet and `?view=mine` Mine. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
	import Discover from '$lib/client/discover/Discover.svelte';
	import NowPage from '$lib/client/now/NowPage.svelte';
	import { layout } from '$lib/client/layout.svelte';

	let { data } = $props();
</script>

{#if layout.canvas}
	<Discover lists={data.lists} first={data.first} />
	<ColdDrawer at="line" />
{:else}
	<NowPage />
	<ColdDrawer at="line" page />
{/if}
