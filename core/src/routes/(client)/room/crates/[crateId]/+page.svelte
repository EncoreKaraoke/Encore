<!-- C-13 Crate editor. -->
<script lang="ts">
	import CrateEditor from '$lib/client/room/CrateEditor.svelte';

	let { data } = $props();
</script>

{#key data.id}<CrateEditor id={data.id} load={data.crate} />{/key}
