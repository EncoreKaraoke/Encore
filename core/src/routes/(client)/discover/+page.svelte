<!-- G-05 Discover. shortcut: at /discover until G-05's switch PR (#2010) moves it to / (DL-BLD-58). -->
<script lang="ts">
	import Discover from '$lib/client/discover/Discover.svelte';

	let { data } = $props();
</script>

<Discover lists={data.lists} />
