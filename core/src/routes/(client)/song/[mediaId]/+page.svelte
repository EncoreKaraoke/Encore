<!-- G-10: `/song/[mediaId]` loaded cold opens the song sheet over Discover, on this same entry (AR-32); a shallow
  `/song/…` from a card never loads this. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import Discover from '$lib/client/discover/Discover.svelte';
	import { openSongSheetCold } from '$lib/client/shell/history.svelte';

	let { data } = $props();
	// Once the router is up (as the layout's `?state=cantmake`), on the load's own entry.
	afterNavigate(({ type }) => {
		if (type === 'enter' && page.params.mediaId) openSongSheetCold(page.params.mediaId);
	});
</script>

<Discover lists={data.lists} first={data.first} />
