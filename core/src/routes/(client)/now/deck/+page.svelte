<!-- G-23 (DL-BLD-205): `/now/deck`. On the canvas, loaded cold, the side panel on On deck over Discover, as `/now`
  does. On a phone (ENC-NGBE-090: no drawer) On deck is this page, which Get ready and `/turn` push; with no turn of
  yours to show, Now. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
	import Discover from '$lib/client/discover/Discover.svelte';
	import NowPage from '$lib/client/now/NowPage.svelte';
	import PartyDeck, { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { layout } from '$lib/client/layout.svelte';

	let { data } = $props();
</script>

{#if layout.canvas}
	<Discover lists={data.lists} first={data.first} />
	<ColdDrawer at="deck" />
{:else if deckTurnId()}
	<main class="enc-deck-page" data-region="deck-page"><ScreenBanner /><PartyDeck /></main>
{:else}
	<NowPage />
{/if}

<style>
	/* The phone page's own insets, as Waiting's (G-22): the drawer gave On deck its box before (ENC-NGBE-090). */
	.enc-deck-page {
		display: grid;
		align-content: start;
		min-width: 0;
		padding: var(--enc-space-xs) var(--enc-space-base) calc(var(--enc-space-xl) + var(--dock-h, 0rem));
	}
</style>
