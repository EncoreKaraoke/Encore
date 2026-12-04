<script lang="ts">
	// S-04: a list that is loading: rows of art, title and sub line.
	import { t } from '$lib/copy';

	interface SkeletonGroupProps {
		count?: number;
		sub?: boolean;
		label?: string;
	}

	let { count = 4, sub = true, label = t.state.loading.generic }: SkeletonGroupProps = $props();
</script>

<div class="group">
	<p class="vh" role="status">{label}</p>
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
	li {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
	}
	.lines {
		flex: 1;
		display: grid;
	}
</style>
