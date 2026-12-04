<!-- (client) (01 §3, AR-09): the shell, the shared PartyClient, the banner slot, the Toaster, the Now bar (G-18) with
  the app navigation (G-19), and the drawer shell it opens. shortcut: the drawer's parts are placeholders until H-05
  (the song card and its playback row, which also waits on #1916's playback ops), G-27 and G-20 fill them; the wide
  strip, rail and side panel are phase 5. -->
<script lang="ts">
	import '../../phone.css';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import EncShell from '$lib/client/shell/EncShell.svelte';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import NowDrawer from '$lib/client/drawer/NowDrawer.svelte';
	import { closeOverlay } from '$lib/client/shell/history.svelte';
	import { currentPlace } from '$lib/client/nav/place';

	let { children } = $props();

	const current = $derived(
		currentPlace({
			pathname: page.url.pathname,
			routeId: page.route.id,
			overlay: !!(page.state.drawer || page.state.sheet)
		})
	);
</script>

<EncShell toaster>
	<div class="page">{@render children()}</div>
	<div class="dock" data-region="nowbar"><PartyNowBar tab={current} /></div>
	<NowDrawer open={!!page.state.drawer} at={page.state.drawer ?? 'song'} onclose={closeOverlay}>
		{#snippet card()}<p>{t.drawer.nothingOn}</p>{/snippet}
		{#snippet line()}<h3 id="ds-line" tabindex="-1">{t.line.title}</h3>{/snippet}
	</NowDrawer>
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
</style>
