<!-- ENC-NGF-001: the phone and tablet shell, below 64em. The page, the Now bar under it (G-18, G-19) and the drawer it
  opens (G-27, G-20), as today; the next-gen phone slices replace these pieces here only. Styles: shell.css. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import NowDrawer from '$lib/client/drawer/NowDrawer.svelte';
	import { nowPull } from '$lib/client/nowbar/now-pull.svelte';
	import type { DrawerPart } from '$lib/client/drawer/snaps';
	import type { Place } from '$lib/client/nav/place';
	import { closeOverlay } from './history.svelte';

	interface Props {
		tab: Place;
		/** S-10 or the Singing overlay covers the page. */
		inert: boolean;
		/** The drawer part on show (On deck only while it has your next turn). */
		partOf: (at: DrawerPart) => DrawerPart;
		card: Snippet;
		line: Snippet;
		room: Snippet;
		deck: Snippet;
		children: Snippet;
	}
	let { tab, inert, partOf, card, line, room, deck, children }: Props = $props();
</script>

<!-- S-10 and the Singing overlay cover the page, so the page leaves the tab order while they show. -->
<div class="enc-shell-page" data-shell="phone" inert={inert}>{@render children()}</div>
<!-- #5615: the Singing overlay stops above the tabs, so they stay live under it; only the pill it covers is inert. -->
<!-- ENC-NGNOW-001: Now is the mini-player's own page, so it shows neither the bar nor the tabs; nor does the Cheers
  picker it pushes (NEW-01). -->
{#if page.route.id !== '/(client)/now' && page.route.id !== '/(client)/now/cheers'}
	<div class="enc-shell-dock" data-region="nowbar"><PartyNowBar tab={tab} /></div>
{/if}
<NowDrawer
	open={!!page.state.drawer}
	at={partOf(page.state.drawer ?? 'song')}
	onclose={closeOverlay}
	pull={nowPull}
	card={card}
	line={line}
	room={room}
	deck={deck}
/>
