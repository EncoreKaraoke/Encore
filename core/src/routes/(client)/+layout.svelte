<!-- (client) (01 §3, AR-09): the shell, the shared PartyClient, the banner slot, the Toaster, the Now bar (G-18) with
  the app navigation (G-19), and the drawer it opens with the song card and its reactions (G-27) over The line (G-20).
  The room controls (H-05) are the card's playback row and the Room row and sheet. Wide, the bar is the rail and the
  docked strip (ENC-WIDE-001); shortcut: the side panel is still phase 5. -->
<script lang="ts">
	import '../../phone.css';
	import { page } from '$app/state';
	import EncShell from '$lib/client/shell/EncShell.svelte';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import NowDrawer from '$lib/client/drawer/NowDrawer.svelte';
	import PartyNowCard from '$lib/client/drawer/PartyNowCard.svelte';
	import PartyLine from '$lib/client/drawer/PartyLine.svelte';
	import PartyRoom from '$lib/client/drawer/PartyRoom.svelte';
	import PartyBecomeHost from '$lib/client/host/PartyBecomeHost.svelte';
	import PartyTakeHost from '$lib/client/host/PartyTakeHost.svelte';
	import { afterNavigate } from '$app/navigation';
	import { closeOverlay, openSheetCold } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { currentPlace } from '$lib/client/nav/place';
	import WakingRoom from '$lib/client/moment/WakingRoom.svelte';

	let { data, children } = $props();

	// G-10: the song sheet opens over whichever page a card was tapped on, loaded the first time it's needed (AR-08).
	const songSheet = lazySheet('song', () => import('$lib/client/song/SongSheet.svelte'));
	const songId = $derived(page.state.sheet === 'song' ? page.state.song : undefined);
	$effect(() => {
		if (songId) void songSheet.load();
	});
	// Its Report a lyrics problem sheet, which takes the song sheet's entry.
	const reportSheet = lazySheet('report', () => import('$lib/client/song/ReportSheet.svelte'));
	const reportId = $derived(page.state.sheet === 'report' ? page.state.song : undefined);
	$effect(() => {
		if (reportId) void reportSheet.load();
	});

	// S-10: a full page over this one, a shallow state of its URL (AR-33), loaded the first time it opens (AR-08).
	// D-32's `?state=cantmake` opens it on load. shortcut: the line's "Held" link pushes it once G-20 builds The line.
	const cantMake = lazySheet('cantmake', () => import('$lib/client/cantmake/CantMake.svelte'));
	const cantMakeOpen = $derived(page.state.sheet === 'cantmake');
	$effect(() => {
		if (cantMakeOpen) void cantMake.load();
	});
	afterNavigate(({ type }) => {
		if (type === 'enter' && page.url.searchParams.getAll('state').some((s) => s.split(',').includes('cantmake')))
			openSheetCold('cantmake');
	});

	const current = $derived(
		currentPlace({
			pathname: page.url.pathname,
			routeId: page.route.id,
			overlay: !!(page.state.drawer || page.state.sheet)
		})
	);
</script>

<EncShell toaster="dock">
	<!-- S-09: while the box is starting, the waiting screen in the page's place, with no Now bar or drawer. -->
	{#if data.starting}
		<WakingRoom />
	{:else}
		<!-- S-10 covers the page, so the page leaves the tab order while it shows. -->
		<div class="page" inert={cantMakeOpen}>{@render children()}</div>
		<div class="dock" data-region="nowbar"><PartyNowBar tab={current} /></div>
		<NowDrawer open={!!page.state.drawer} at={page.state.drawer ?? 'song'} onclose={closeOverlay}>
			{#snippet card()}<div data-region="song-card"><PartyNowCard /></div>{/snippet}
			{#snippet line()}<PartyLine />{/snippet}
			{#snippet room()}<PartyRoom />{/snippet}
		</NowDrawer>
		{#if songSheet.component && songId}
			{#key songId}<songSheet.component id={songId} onclose={closeOverlay} />{/key}
		{/if}
		<PartyBecomeHost />
		<PartyTakeHost />
		{#if cantMake.component && cantMakeOpen}<cantMake.component onclose={closeOverlay} />{/if}
	{/if}
	{#if reportSheet.component && reportId}
		{#key reportId}<reportSheet.component id={reportId} onclose={closeOverlay} />{/key}
	{/if}
</EncShell>

<style>
	/* The page ends above the bar: NowBar publishes its height, 0 while the keyboard hides it (C-NOW-02). */
	.page {
		padding-bottom: var(--dock-h, 0rem);
	}
	/* Under every sheet and the drawer (BottomSheet sits at 50), which cover it on phone and tablet (G-19 §5). */
	.dock {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 40;
	}
	/* Wide (ENC-WIDE-001): the rail on the left, and the strip along the bottom of the page column only, so the rail
	   keeps its full height. No rail (while you sing), no room for one. 130 % text: the icon rail grows with its labels. */
	/* The toaster too (EncShell's, outside .page): a wide toast starts at the rail's edge (ENC-WIDE-003). */
	@media (width >= 64em) {
		.page,
		.dock,
		:global(.enc-toaster) {
			--enc-rail-w: var(--enc-size-rail);
		}
		.page:has(~ .dock :global([data-region='nav'])) {
			padding-left: var(--enc-rail-w);
		}
		.dock:has(:global([data-region='nav'])) {
			left: var(--enc-rail-w);
		}
	}
	@media (width >= 64em) and (width < 80em) {
		.page,
		.dock,
		:global(.enc-toaster) {
			--enc-rail-w: var(--enc-size-rail-icon);
		}
		:global(html[data-text='130']) .page,
		:global(html[data-text='130']) .dock,
		:global(html[data-text='130'] .enc-toaster) {
			--enc-rail-w: calc(var(--enc-size-rail-icon) * 1.3);
		}
	}
</style>
