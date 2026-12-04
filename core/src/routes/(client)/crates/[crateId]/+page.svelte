<!-- G-08 Crate. -->
<script lang="ts">
	import Crate from '$lib/client/crate/Crate.svelte';

	let { data } = $props();
</script>

<Crate crate={data.crate} />
