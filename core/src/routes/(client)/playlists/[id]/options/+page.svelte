<!-- G-13 Playlist options (wide): the playlist's header ⋯ as a centre page. Keyed by the id, so another list is fresh. -->
<script lang="ts">
	import { page } from '$app/state';
	import PlaylistOptions from '$lib/client/playlists/PlaylistOptions.svelte';
</script>

{#key page.params.id}
	<PlaylistOptions id={page.params.id ?? ''} />
{/key}
