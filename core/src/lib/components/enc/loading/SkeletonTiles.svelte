<script lang="ts">
	// S-04: a grid of browse tiles (C4) that is loading.
	import { kitWords } from '../kit-words';

	interface SkeletonGroupProps {
		count?: number;
		/** The screen's loading words, read out once; null when a `Loading` around it reads them. */
		label?: string | null;
	}

	const kit = kitWords();
	let { count = 4, label = kit.loading.label }: SkeletonGroupProps = $props();
</script>

<div class="group" data-skeleton="tiles">
	{#if label}<p class="vh" role="status">{label}</p>{/if}
	<div class="grid" aria-hidden="true">
		{#each { length: count }, i (i)}
			<span class="sk sk-tile"></span>
		{/each}
	</div>
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-tile-rail) * 1.1)), 1fr));
		gap: var(--enc-space-sm);
	}
</style>
