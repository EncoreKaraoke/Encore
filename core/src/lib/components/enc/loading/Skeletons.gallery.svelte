<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'Skeletons', title: 'Skeletons', surfaces: ['app'] };
</script>

<script lang="ts">
	// S-04 (02 C16): every skeleton shape, the slow line before and after its 5 s, and `Loading` as Discover uses it.
	// `?delay=<ms>` settles Discover's wait after that long (none: it never settles), so a test can time the 300 ms
	// gate and the 5 s line; the offline copy waits forever on a phone that is not online.
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import Loading from './Loading.svelte';
	import SkeletonRows from './SkeletonRows.svelte';
	import SkeletonSettings from './SkeletonSettings.svelte';
	import SkeletonShelf from './SkeletonShelf.svelte';
	import SkeletonStory from './SkeletonStory.svelte';
	import SkeletonTiles from './SkeletonTiles.svelte';
	import SlowLine from './SlowLine.svelte';

	const LONG_AGO = 0;
	const now = Date.now();

	let pending = $state(true);
	// When the wait began, on the page's own clock, so a test can time what follows from it.
	let began = $state<number | null>(null);
	onMount(() => {
		began = performance.now();
		const delay = Number(page.url.searchParams.get('delay'));
		if (!delay) return;
		const timer = setTimeout(() => (pending = false), delay);
		return () => clearTimeout(timer);
	});
</script>

<div class="states">
	<div data-state="shelf-rail"><SkeletonShelf label={t.state.loading.ideas} /></div>
	<div data-state="shelf-one-row">
		<SkeletonShelf layout="grid-one-row" count={6} label={t.state.loading.generic} />
	</div>
	<div data-state="rows"><SkeletonRows count={3} /></div>
	<div data-state="rows-no-sub"><SkeletonRows count={2} sub={false} /></div>
	<div data-state="tiles"><SkeletonTiles count={4} /></div>
	<div data-state="story"><SkeletonStory label={t.state.loading.night} /></div>
	<div data-state="settings"><SkeletonSettings label={t.state.loading.generic} /></div>
	<div data-state="slow"><SlowLine label={t.state.loading.generic} since={LONG_AGO} /></div>
	<div data-state="not-slow-yet"><SlowLine label={t.state.loading.generic} since={now} /></div>
	<div data-state="slow-offline"><SlowLine label={t.state.loading.generic} since={LONG_AGO} offline /></div>
	<div data-state="discover" data-began={began}>
		<Loading pending={pending} label={t.state.loading.ideas} shape="shelf" groups={3} offline={false}>
			<span data-loaded></span>
		</Loading>
	</div>
	<div data-state="discover-offline">
		<Loading pending label={t.state.loading.ideas} shape="shelf" offline>
			<span data-loaded></span>
		</Loading>
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* Discover's column pads by space.base, which the shelf rail bleeds into; the frame pads by space.md (as Shelf's). */
	[data-state='shelf-rail'],
	[data-state^='discover'] {
		padding-inline: calc(var(--enc-space-base) - var(--enc-space-md));
	}
</style>
