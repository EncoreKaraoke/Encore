<!-- G-14 New playlist (wide): the sheet as a centre page (spot-playlist-name, wide.md §4 Centre pages). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import PlaylistNameSheet from '$lib/client/playlists/PlaylistNameSheet.svelte';

	function back() {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/(client)/playlists'), { replaceState: true });
	}
</script>

<PlaylistNameSheet asPage onclose={back} />
