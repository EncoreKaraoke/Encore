<!-- G-10: `/song/[mediaId]/report` loaded cold opens Report over Discover, on this same entry (AR-32); Report from the
  song sheet takes its place shallow and never loads this. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import Discover from '$lib/client/discover/Discover.svelte';
	import { openReportSheetCold } from '$lib/client/shell/history.svelte';

	let { data } = $props();
	// Once the router is up, on the load's own entry, as the song sheet's cold load.
	afterNavigate(({ type }) => {
		if (type === 'enter' && page.params.mediaId) openReportSheetCold(page.params.mediaId);
	});
</script>

<Discover lists={data.lists} first={data.first} />
