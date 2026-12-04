<!-- G-13 Playlist. Keyed by the id, so another list is a fresh page. -->
<script lang="ts">
	import { page } from '$app/state';
	import PlaylistPage from '$lib/client/playlists/PlaylistPage.svelte';
</script>

{#key page.params.id}
	<PlaylistPage id={page.params.id ?? ''} />
{/key}
