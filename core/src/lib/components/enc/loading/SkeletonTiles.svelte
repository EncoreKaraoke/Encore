<script lang="ts">
	// S-04: a grid of browse tiles (C4) that is loading.
	import { t } from '$lib/copy';

	interface SkeletonGroupProps {
		count?: number;
		label?: string;
	}

	let { count = 4, label = t.state.loading.generic }: SkeletonGroupProps = $props();
</script>

<div class="group">
	<p class="vh" role="status">{label}</p>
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
