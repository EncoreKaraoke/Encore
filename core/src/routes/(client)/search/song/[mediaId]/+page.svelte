<!-- ENC-NGSR-003 (search.md `song`): the Song page, pushed in Search on a phone. Wide never pushes it, so there a cold
  load of this URL is Search with G-10's sheet over it, on this same entry (AR-32). -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { layout } from '$lib/client/layout.svelte';
	import Search from '$lib/client/search/Search.svelte';
	import SongPage from '$lib/client/song/SongPage.svelte';
	import { openSongSheetCold } from '$lib/client/shell/history.svelte';

	afterNavigate(({ type }) => {
		if (type === 'enter' && layout.canvas && page.params.mediaId) openSongSheetCold(page.params.mediaId);
	});
</script>

{#if layout.canvas}
	<Search />
{:else if page.params.mediaId}
	{#key page.params.mediaId}<SongPage id={page.params.mediaId} />{/key}
{/if}
