<!-- G-18 AT-04: a cold load of `/now` or `/line` opens the drawer at that part on this same entry; its close replaces
  the page with home, so Back gets no extra entry (`closeOverlay`). The layout renders the drawer; the route draws
  Discover under it (#2838). After the first navigation: shallow state cannot be written before the router runs. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { openDrawerCold, openRoomSheet, openRowSheetCold } from '$lib/client/shell/history.svelte';
	import { layout } from '$lib/client/layout.svelte';

	let { at }: { at: 'song' | 'line' } = $props();

	afterNavigate(() => {
		if (page.state.drawer) return;
		// G-20: `/line?view=mine` opens The line at Mine.
		if (at === 'line' && page.url.searchParams.get('view') === 'mine') layout.lineView = 'mine';
		// H-07: `/line?row=<turnId>` is that row's sheet over The line.
		const row = at === 'line' ? page.url.searchParams.get('row') : null;
		if (row) return openRowSheetCold(row);
		openDrawerCold(at);
		// H-05: `/now?room=1` is the Room sheet over the drawer.
		if (page.url.searchParams.get('room') === '1') openRoomSheet();
	});
</script>
