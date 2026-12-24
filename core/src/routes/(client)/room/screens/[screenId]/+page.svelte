<!-- C-08: `/room/screens/[screenId]` loaded cold renders Screens with that screen's row open in place (ENC-NGSET-005,
  AT-SET-16); a row opens on the page, it never navigates. An id not in the list opens nothing. The route goes with
  the old pages in ENC-NGSET-090. -->
<script lang="ts">
	import { page } from '$app/state';
	import ScreensPage from '$lib/client/room/ScreensPage.svelte';
</script>

<ScreensPage open={page.params.screenId} />
