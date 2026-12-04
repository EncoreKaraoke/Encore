<script lang="ts">
	// S-04: a list that is loading: rows of art, title and sub line.
	import { t } from '$lib/copy';

	interface SkeletonGroupProps {
		count?: number;
		sub?: boolean;
		/** The screen's loading words, read out once; null when a `Loading` around it reads them. */
		label?: string | null;
	}

	let { count = 4, sub = true, label = t.state.loading.generic }: SkeletonGroupProps = $props();
</script>

<div class="group" data-skeleton="rows">
	{#if label}<p class="vh" role="status">{label}</p>{/if}
	<ul aria-hidden="true">
		{#each { length: count }, i (i)}
			<li>
				<span class="sk sk-row"></span>
				<span class="lines">
					<span class="sk sk-t"></span>
					{#if sub}<span class="sk sk-s"></span>{/if}
				</span>
			</li>
		{/each}
	</ul>
</div>

<style>
	ul {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* The real C2 row's box, so nothing shifts when the songs land (S-04 §3). */
	li {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: calc(var(--enc-size-row) + var(--enc-space-2xs));
		padding: var(--enc-space-xs);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
	.lines {
		flex: 1;
		display: grid;
	}
</style>
