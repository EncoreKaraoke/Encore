<!-- C-09: `/room/screens/add` loaded cold renders Screens with Add a screen open, on this same entry (AR-32); C-08's
  button opens the shallow `/room/screens/add`, which never loads this. Fixed, so it wins over `[screenId]`. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import ScreensPage from '$lib/client/room/ScreensPage.svelte';
	import { openSheetCold } from '$lib/client/shell/history.svelte';

	afterNavigate(({ type }) => {
		if (type === 'enter') openSheetCold('add-screen');
	});
</script>

<ScreensPage />
