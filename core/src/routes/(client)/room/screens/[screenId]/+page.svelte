<!-- C-08: `/room/screens/[screenId]` loaded cold renders Screens with that screen's sheet open, on this same entry
  (AR-32); a card's shallow `/room/screens/…` never loads this. An id not in the list is "That screen was removed". -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import ScreensPage from '$lib/client/room/ScreensPage.svelte';
	import { openScreenSheet } from '$lib/client/shell/history.svelte';

	afterNavigate(({ type }) => {
		if (type === 'enter' && page.params.screenId) openScreenSheet(page.params.screenId, true);
	});
</script>

<ScreensPage />
