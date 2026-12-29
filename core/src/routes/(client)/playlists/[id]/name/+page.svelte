<!-- G-14 Rename on the canvas (#6047, spot-playlist-name): a centre page keyed by the list; Back is where it came from. -->
<script lang="ts">
	import { page } from '$app/state';
	import PlaylistNameSheet from '$lib/client/playlists/PlaylistNameSheet.svelte';
</script>

{#key page.params.id}
	<PlaylistNameSheet page id={page.params.id ?? ''} />
{/key}
