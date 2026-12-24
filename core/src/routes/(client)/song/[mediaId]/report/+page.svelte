<!-- G-10: `/song/[mediaId]/report` loaded cold opens Report over Discover, on this same entry (AR-32); Report from the
  song sheet takes its place shallow and never loads this. On the canvas (ENC-NGW-008) this URL is Report's centre
  page, cold or pushed (`openReport`); `?from=now` when Now in place opened it. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import Discover from '$lib/client/discover/Discover.svelte';
	import ReportPage from '$lib/client/song/ReportPage.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { openReportSheetCold } from '$lib/client/shell/history.svelte';

	let { data } = $props();
	// Once the router is up, on the load's own entry, as the song sheet's cold load.
	afterNavigate(({ type }) => {
		if (type === 'enter' && page.params.mediaId && !layout.canvas) openReportSheetCold(page.params.mediaId);
	});
</script>

{#if layout.canvas}
	{#key page.params.mediaId}<ReportPage
			id={page.params.mediaId ?? ''}
			fromNow={page.url.searchParams.get('from') === 'now'}
		/>{/key}
{:else}
	<Discover lists={data.lists} first={data.first} />
{/if}
