<!-- G-14 Rename playlist (wide): the sheet as a centre page (wide.md §4 Centre pages). Keyed by the id, so another
  list is fresh; Save name goes back to the page it came from. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import PlaylistNameSheet from '$lib/client/playlists/PlaylistNameSheet.svelte';

	function back(id: string) {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/(client)/playlists/[id]', { id }), { replaceState: true });
	}
</script>

{#key page.params.id}
	<PlaylistNameSheet asPage id={page.params.id ?? ''} onclose={() => back(page.params.id ?? '')} />
{/key}
