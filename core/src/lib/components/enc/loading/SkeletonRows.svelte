<script lang="ts">
	// S-04: a list that is loading: rows of art, title and sub line.
	import { kitWords } from '../kit-words';

	interface SkeletonGroupProps {
		count?: number;
		sub?: boolean;
		/** The screen's loading words, read out once; null when a `Loading` around it reads them. */
		label?: string | null;
	}

	const kit = kitWords();
	let { count = 4, sub = true, label = kit.loading.label }: SkeletonGroupProps = $props();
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
	/* Wider than a phone the rows go two-up, as the real lists do (S-04 §3, app.css `.rows`). */
	@media (width >= 37.5em) {
		ul {
			grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-phone) * 0.9)), 1fr));
			gap: var(--enc-space-2xs) var(--enc-space-md);
			min-width: 0;
		}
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
