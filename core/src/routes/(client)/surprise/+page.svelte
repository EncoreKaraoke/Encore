<!-- G-11: `/surprise` loaded cold opens Surprise me over Discover (AR-32); a shallow `/surprise` from Discover's button
  never loads this. -->
<script lang="ts">
	import Discover from '$lib/client/discover/Discover.svelte';

	let { data } = $props();
</script>

<Discover lists={data.lists} first={data.first} cold="surprise" />
