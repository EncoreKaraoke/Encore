<!-- ENC-NGSR-003 (search.md `song`): the Song page, pushed in Search. On the canvas it is a centre page (ENC-NGW-008,
  r6 `spot-song`), with the Line and the band still there. -->
<script lang="ts">
	import { page } from '$app/state';
	import SongPage from '$lib/client/song/SongPage.svelte';
</script>

{#if page.params.mediaId}
	{#key page.params.mediaId}<SongPage id={page.params.mediaId} />{/key}
{/if}
