<!-- ENC-NGF-001: today's wide shell, at 64em and up, until next-gen's wide layout (stage 5). The rail and docked strip
  (ENC-WIDE-001) before the page, so the rail comes first in DOM order (G-19 §6, #4963), and the drawer as the side
  panel beside the page (ENC-WIDE-002). Styles: shell.css. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import SidePanel from '$lib/client/drawer/SidePanel.svelte';
	import PartyRoom from '$lib/client/drawer/PartyRoom.svelte';
	import type { DrawerPart } from '$lib/client/drawer/snaps';
	import type { Place } from '$lib/client/nav/place';
	import { layout } from '$lib/client/layout.svelte';
	import { closePanel } from './history.svelte';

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

	const sided = $derived(layout.panelOpen);
</script>

<div class="enc-shell-dock" class:sided={sided} data-region="nowbar" data-sided={sided || undefined}>
	<PartyNowBar tab={tab} />
</div>
<div class="enc-shell-page" class:sided={sided} data-shell="wide" inert={inert}>{@render children()}</div>
<SidePanel
	open={sided}
	at={partOf(layout.drawerAt)}
	onclose={closePanel}
	card={card}
	line={line}
	room={room}
	deck={deck}
/>
<!-- H-05: a cold `/now?room=1` on wide is the Room sheet over the page, the panel closed, as the prototype's `#room`
  (#3522). -->
{#if !sided}<PartyRoom row={false} />{/if}
