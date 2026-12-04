<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'Skeletons', title: 'Skeletons', surfaces: ['app'] };
</script>

<script lang="ts">
	// S-04 (02 C16): a shelf as a rail and as one grid row, rows with and without the sub line, browse tiles, and the
	// slow line before and after its 5 s.
	import { t } from '$lib/copy';
	import SkeletonRows from './SkeletonRows.svelte';
	import SkeletonShelf from './SkeletonShelf.svelte';
	import SkeletonTiles from './SkeletonTiles.svelte';
	import SlowLine from './SlowLine.svelte';

	const LONG_AGO = 0;
	const now = Date.now();
</script>

<div class="states">
	<div data-state="shelf-rail"><SkeletonShelf label={t.state.loading.ideas} /></div>
	<div data-state="shelf-one-row"><SkeletonShelf layout="grid-one-row" count={6} /></div>
	<div data-state="rows"><SkeletonRows count={3} /></div>
	<div data-state="rows-no-sub"><SkeletonRows count={2} sub={false} /></div>
	<div data-state="tiles"><SkeletonTiles count={4} /></div>
	<div data-state="slow"><SlowLine label={t.state.loading.generic} since={LONG_AGO} /></div>
	<div data-state="not-slow-yet"><SlowLine label={t.state.loading.generic} since={now} /></div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-lg);
	}
</style>
