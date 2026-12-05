<!-- C-14: `/room/crates/{id}/add` loaded cold renders C-13 with Add songs open, on this same entry (AR-32); C-13's
  button opens the shallow `/room/crates/{id}/add`, which never loads this. -->
<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import CrateEditor from '$lib/client/room/CrateEditor.svelte';
	import { openSheetCold } from '$lib/client/shell/history.svelte';

	let { data } = $props();
	afterNavigate(({ type }) => {
		if (type === 'enter') openSheetCold('add-songs');
	});
</script>

{#key data.id}<CrateEditor id={data.id} load={data.crate} />{/key}
