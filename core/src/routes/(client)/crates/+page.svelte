<!-- G-09 All crates. -->
<script lang="ts">
	import type { Snapshot } from './$types';
	import AllCrates from '$lib/client/discover/AllCrates.svelte';

	let { data } = $props();
	let crates: AllCrates | undefined = $state();

	// Back from a crate: focus returns to the tile that opened it (G-09 §6, #4909).
	export const snapshot: Snapshot<string | null> = {
		capture: () => crates?.capture() ?? null,
		restore: (href) => crates?.restore(href)
	};
</script>

<AllCrates bind:this={crates} crates={data.crates} />
