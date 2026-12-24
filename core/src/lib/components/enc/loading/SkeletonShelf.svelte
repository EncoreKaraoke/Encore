<script lang="ts">
	// S-04: a shelf that is loading, in the shape of what's coming: a heading and a rail (or one row) of song tiles.
	interface SkeletonGroupProps {
		count?: number;
		layout?: 'rail' | 'grid-one-row' | 'enc-rail';
		sub?: boolean;
		/** The screen's loading words, read out once; null when a `Loading` around it reads them. */
		label: string | null;
	}

	let { count = 4, layout = 'rail', sub = true, label }: SkeletonGroupProps = $props();
</script>

<div class="group" data-skeleton="shelf">
	{#if label}<p class="vh" role="status">{label}</p>{/if}
	<div aria-hidden="true">
		<span class="sk sk-h"></span>
		<div class="rail" data-layout={layout}>
			{#each { length: count }, i (i)}
				<span class="tile">
					<span class="sk sk-art"></span>
					<span class="sk sk-t"></span>
					{#if sub}<span class="sk sk-s"></span>{/if}
				</span>
			{/each}
		</div>
	</div>
</div>

<style>
	/* The loaded shelf's rail (Shelf, app.css `.rail`): the same gap and insets, out to the page's edges, so the tiles
	  come in where their blocks were. */
	.rail {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: var(--enc-size-tile-rail);
		gap: var(--enc-space-md);
		margin: var(--enc-space-sm) calc(var(--enc-space-base) * -1) 0;
		padding: var(--enc-space-3xs) var(--enc-space-base) var(--enc-space-xs);
		overflow: hidden;
		/* A rail is as wide as its column, never as wide as its tiles. */
		contain: inline-size;
	}
	/* Wide: the loaded shelf's one-row grid (Shelf, app.css `.rail`), as many rail-width tiles as fit, clipped to the
	  one row (S-04 §3). */
	.rail[data-layout='grid-one-row'] {
		grid-auto-flow: row;
		grid-template-columns: repeat(auto-fill, var(--enc-size-tile-rail));
		grid-template-rows: auto;
		grid-auto-rows: 0;
		gap: 0 var(--enc-space-md);
		/* The tiles past the row sit in 0-high rows under it: the space below is a margin, not padding, so the rail's
		   clip hides them (#4990). */
		margin: var(--enc-space-sm) 0 var(--enc-space-xs);
		padding: var(--enc-space-3xs) 0 0;
	}
	/* The canvas's EncRail: its tile width from the column (EncRail's 3.5 / 4.5 / 5.5 with no bleed), its gap, cut at
	   the column's edge (r6 spot-loading). */
	.group:has([data-layout='enc-rail']) {
		container-type: inline-size;
	}
	.rail[data-layout='enc-rail'] {
		--n: 3.5;
		--gap: var(--enc-space-sm);
		grid-auto-columns: calc((100cqi - (var(--n) - 0.5) * var(--gap)) / var(--n));
		gap: var(--gap);
		margin-inline: 0;
		padding-inline: 0;
	}
	@container (width >= 34rem) {
		.rail[data-layout='enc-rail'] {
			--n: 4.5;
		}
	}
	@container (width >= 46rem) {
		.rail[data-layout='enc-rail'] {
			--n: 5.5;
		}
	}
</style>
