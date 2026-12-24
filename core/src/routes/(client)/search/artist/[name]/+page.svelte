<!-- ENC-NGSR-005 (search.md `list-artist`): one artist's songs, pushed in Search from the Song page. -->
<script lang="ts">
	import { page } from '$app/state';
	import ArtistList from '$lib/client/search/ArtistList.svelte';

	let { data } = $props();
</script>

{#key page.params.name}<ArtistList artist={data.artist} name={page.params.name ?? ''} />{/key}
