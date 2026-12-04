<!-- G-18 AT-04: a cold load of `/now` or `/line` opens the drawer at that part on this same entry; its close replaces
  the page with home, so Back gets no extra entry (`closeOverlay`). The layout renders the drawer; this page has
  nothing of its own under it. After the first navigation: shallow state cannot be written before the router runs. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { openDrawerCold, openRoomSheet } from '$lib/client/shell/history.svelte';

	let { at }: { at: 'song' | 'line' } = $props();

	afterNavigate(() => {
		if (page.state.drawer) return;
		openDrawerCold(at);
		// H-05: `/now?room=1` is the Room sheet over the drawer.
		if (page.url.searchParams.get('room') === '1') openRoomSheet();
	});
</script>
