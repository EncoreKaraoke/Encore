<!-- ENC-NGRM-002, ENC-NGSET-012 (AT-SET-28): a shelf's options, pushed from its cog. -->
<script lang="ts">
	import ShelfOptions from '$lib/client/discover/ShelfOptions.svelte';

	let { data } = $props();
</script>

<ShelfOptions shelf={data.shelf} crate={data.crate} />
