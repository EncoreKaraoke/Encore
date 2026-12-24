<!-- ENC-NGW-001 (wide.md §2 Canvas): the wide canvas, from `breakpoint.tablet` up. One grid, `centre line / band
  band`, the height of the window, with no page scroll: the centre column (the top band, the Tonight bar while the
  Line is folded, then the page) scrolls on its own; the Line pane on the right; the band along the foot. The fold
  is kept on this device; never set, the Line starts folded where one pane shows at a time (under 46em, the host's
  under 51em). The band at rest is WideBand, and its song grows Now in place over the centre (ENC-NGW-003). A centre
  page (../wide/centre-page.ts) leads with its own Back and title in place of the top band. Until the rest of R-WIDE
  lands, the band's turn shapes are today's Now strip, the drawer's other parts open in the side panel, and pages
  keep their phone layout in the centre column (build-plan-wide-tv.md § Release groups).
  Styles: shell.css. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import SidePanel from '$lib/client/drawer/SidePanel.svelte';
	import PartyRoom from '$lib/client/drawer/PartyRoom.svelte';
	import type { DrawerPart } from '$lib/client/drawer/snaps';
	import { fullLineOf } from '$lib/client/drawer/line';
	import type { Place } from '$lib/client/nav/place';
	import { layout } from '$lib/client/layout.svelte';
	import { device } from '$lib/client/device.svelte';
	import TopBand from '$lib/client/wide/TopBand.svelte';
	import TonightBar from '$lib/client/wide/TonightBar.svelte';
	import LinePane from '$lib/client/wide/LinePane.svelte';
	import NowInPlace from '$lib/client/wide/NowInPlace.svelte';
	import { page } from '$app/state';
	import PartyLine from '$lib/client/drawer/PartyLine.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import { setInCanvas } from '$lib/components/enc/canvas';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { isCentrePage } from '$lib/client/wide/centre-page';
	import { closePanel, lineToPane } from './history.svelte';

	interface Props {
		tab: Place;
		/** S-10 or the Singing overlay covers the page. */
		inert: boolean;
		/** The drawer part on show (On deck only while it has your next turn). */
		partOf: (at: DrawerPart) => DrawerPart;
		card: Snippet;
		room: Snippet;
		deck: Snippet;
		children: Snippet;
	}
	let { tab, inert, partOf, card, room, deck, children }: Props = $props();
	// ENC-NGW-002: the parts drawn in the canvas ask in place and drop their phone fallbacks (ConfirmPair).
	setInCanvas();

	const host = $derived(!!party.me?.isHost);
	const onePane = new MediaQuery('(width < 46em)', false);
	const hostOnePane = new MediaQuery('(width < 51em)', false);
	const folded = $derived(device.lineFolded ?? (host ? hostOnePane.current : onePane.current));
	const count = $derived(fullLineOf(party.lineOrder, party.turns).length);

	// The drawer at The line is the Line pane here: it opens the pane, and the side panel stays for the other parts. A
	// cold `/line` stays on `/line` (#6090).
	$effect(() => {
		if (!layout.panelOpen || layout.drawerAt !== 'line') return;
		lineToPane();
		device.setLineFolded(false);
	});
	const sided = $derived(layout.panelOpen && layout.drawerAt !== 'line');
	// Under a shallow sheet or the drawer the URL is the overlay's; the route still mounted names the page.
	const centre = $derived(isCentrePage(page.route.id));
	const nowv = $derived(!!page.state.nowv);
</script>

<div class="enc-canvas" class:folded={folded} class:host={host} class:sided={sided} class:nowv={nowv}>
	<div class="enc-shell-page" data-shell="wide" inert={inert || nowv}>
		<!-- ENC-NGW-002 (AT-W-04): a centre page leads with its own Back and title, so the top band gives way. -->
		<div class="cin" class:centre={centre} data-centre-page={centre || undefined}>
			{#if !centre}
				<TopBand />
				{#if folded}<TonightBar />{/if}
			{/if}
			{@render children()}
		</div>
	</div>
	<!-- ENC-NGW-003: Now in place over the centre column, the page kept under it (its scroll too). -->
	{#if nowv}<div class="enc-nowv" inert={inert}><NowInPlace /></div>{/if}
	{#if !folded}<LinePane onfold={() => device.setLineFolded(true)}><PartyLine wide /></LinePane>{/if}
	<div class="enc-shell-dock" data-region="nowbar" data-sided={sided || undefined}>
		<!-- ENC-NGW-002 (AT-W-07): S-01 on the canvas is this slim line on the band's top edge, not the phone's plate. Its
		  words are read by EncShell's StatusLine, so the line is no second live region. -->
		{#if connectionBanner.showFor === 'offline'}<p class="conn" data-region="conn-line">{t.state.conn.chip}</p>{/if}
		<PartyNowBar tab={tab} tabs={false} band />
		{#if folded}
			<button
				type="button"
				class="lineopen"
				aria-expanded="false"
				aria-label={t.wide.openLine}
				onclick={() => device.setLineFolded(false)}
			>
				<Queue aria-hidden="true" /><b>{count}</b>
			</button>
		{/if}
	</div>
</div>
<SidePanel open={sided} at={partOf(layout.drawerAt)} onclose={closePanel} card={card} room={room} deck={deck} />
<!-- H-05: a cold `/now?room=1` here is the Room sheet over the page, the panel closed, as the prototype's `#room`
  (#3522). -->
{#if !sided}<PartyRoom row={false} />{/if}
