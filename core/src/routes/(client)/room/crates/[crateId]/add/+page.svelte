<!-- C-14 Add songs to a crate: its own page, pushed from C-13's Add songs row (ENC-NGSET-006). -->
<script lang="ts">
	import AddSongsPage from '$lib/client/room/crates/AddSongsPage.svelte';

	let { data } = $props();
</script>

{#key data.id}<AddSongsPage id={data.id} load={data.crate} />{/key}
