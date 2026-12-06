<!-- G-05 Discover, home at `/`. -->
<script lang="ts">
	import type { Snapshot } from './$types';
	import Discover from '$lib/client/discover/Discover.svelte';

	let { data } = $props();
	let discover: Discover | undefined = $state();

	// Back to Discover: focus returns to the link that left it (G-08-AT-03).
	export const snapshot: Snapshot<string | null> = {
		capture: () => discover?.capture() ?? null,
		restore: (href) => discover?.restore(href)
	};
</script>

<Discover bind:this={discover} lists={data.lists} first={data.first} />
