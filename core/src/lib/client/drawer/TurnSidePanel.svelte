<!-- /turn's side panel on wide (WIDE.md decision 4): the same SidePanel and parts as (client)'s layout, beside Waiting
  (On deck is the (client) drawer's, DL-BLD-205). /turn loads it only on wide, so its own chunk carries none of the drawer (AR-08). -->
<script lang="ts">
	import { layout } from '$lib/client/layout.svelte';
	import { closePanel } from '$lib/client/shell/history.svelte';
	import SidePanel from './SidePanel.svelte';
	import PartyNowCard from './PartyNowCard.svelte';
	import PartyLine from './PartyLine.svelte';
	import PartyRoom from './PartyRoom.svelte';
</script>

{#snippet card()}<div data-region="song-card"><PartyNowCard /></div>{/snippet}
{#snippet line()}<PartyLine />{/snippet}
{#snippet room()}<PartyRoom />{/snippet}
<SidePanel open={layout.panelOpen} at={layout.drawerAt} onclose={closePanel} card={card} line={line} room={room} />
