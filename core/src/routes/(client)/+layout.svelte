<!-- (client) (01 §3, AR-09): the shell, the shared PartyClient, the banner slot, the Toaster and the Now bar with the
  app navigation (G-19). shortcut: the pill (G-18), the wide Rail (phase 5) and the NowDrawer join it in their own
  PRs. -->
<script lang="ts">
	import '../../phone.css';
	import { page } from '$app/state';
	import EncShell from '$lib/client/shell/EncShell.svelte';
	import NowBar from '$lib/client/nowbar/NowBar.svelte';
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
	<div class="dock" data-region="nowbar"><NowBar tab={current} /></div>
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
