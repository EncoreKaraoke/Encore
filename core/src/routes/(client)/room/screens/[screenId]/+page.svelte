<!-- C-08: `/room/screens/[screenId]` loaded cold renders Screens with that screen's row open in place, on this same
  entry (ENC-NGSET-005, AT-SET-16); a row opens on the page, it never navigates. An id not in the list opens nothing,
  and locked it is C-24. The route goes with the old pages in ENC-NGSET-090. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import ScreensPage from '$lib/client/room/ScreensPage.svelte';
	import { openScreenRowCold } from '$lib/client/shell/history.svelte';

	afterNavigate(({ type }) => {
		if (type === 'enter' && page.params.screenId) openScreenRowCold(page.params.screenId);
	});
</script>

<ScreensPage />
