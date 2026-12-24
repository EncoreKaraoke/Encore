<!-- C-09: `/room/screens/add` loaded cold renders Screens with Add a screen open in its row, on this same entry
  (ENC-NGSET-005, AT-SET-17); People's shallow `/room/screens/add` (the sheet) never loads this. Fixed, so it wins over
  `[screenId]`. The route goes with the old pages in ENC-NGSET-090. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import ScreensPage from '$lib/client/room/ScreensPage.svelte';
	import { openAddScreenRowCold } from '$lib/client/shell/history.svelte';

	afterNavigate(({ type }) => {
		if (type === 'enter') openAddScreenRowCold();
	});
</script>

<ScreensPage />
