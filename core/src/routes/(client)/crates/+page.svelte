<!-- G-09 All crates. -->
<script lang="ts">
	import AllCrates from '$lib/client/discover/AllCrates.svelte';

	let { data } = $props();
</script>

<AllCrates crates={data.crates} />
