<!-- ENC-NGF-001: the phone shell, under the canvas. The page and the Now bar under it (G-18, G-19). ENC-NGBE-090: the
  drawer is gone; the bar pushes Now (ENC-NGNOW-001), which has the song, the line and your turn. Styles: shell.css. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import type { Place } from '$lib/client/nav/place';

	interface Props {
		tab: Place;
		/** S-10 or the Singing overlay covers the page. */
		inert: boolean;
		children: Snippet;
	}
	let { tab, inert, children }: Props = $props();
	// ENC-NGNOW-001: Now is the mini-player's own page, so it shows neither the bar nor the tabs; nor does the Cheers
	// picker it pushes (NEW-01), nor Now's old `/line` and `/now/deck`. On deck at `/now/deck` keeps the bar as `/turn`'s
	// own (R5-26: its line 2 is who's singing, and no Get ready over On deck itself).
	const onDeck = $derived(page.route.id === '/(client)/now/deck' && !!deckTurnId());
	const onNow = $derived(
		['/(client)/now', '/(client)/now/cheers', '/(client)/line', '/(client)/now/deck'].includes(page.route.id ?? '') &&
			!onDeck
	);
</script>

<!-- S-10 and the Singing overlay cover the page, so the page leaves the tab order while they show. -->
<div class="enc-shell-page" data-shell="phone" inert={inert}>{@render children()}</div>
<!-- #5615: the Singing overlay stops above the tabs, so they stay live under it; only the pill it covers is inert. -->
{#if !onNow}
	<div class="enc-shell-dock" data-region="nowbar"><PartyNowBar tab={tab} onTurn={onDeck} /></div>
{/if}
