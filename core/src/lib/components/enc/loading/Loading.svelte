<!-- S-04: a page, sheet or list while its data is on the way, in one line. Nothing for the first 300 ms (gate claim
  12), then the screen's skeleton shape with its loading words; after 5 s the slow line above it, unless the phone is
  offline (the S-01 banner says why). The content replaces the blocks in the same boxes. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { roomStatus } from '../room-status';
	import { useDelayed } from './useDelayed.svelte';
	import SlowLine from './SlowLine.svelte';
	import SkeletonRows from './SkeletonRows.svelte';
	import SkeletonSettings from './SkeletonSettings.svelte';
	import SkeletonShelf from './SkeletonShelf.svelte';
	import SkeletonStory from './SkeletonStory.svelte';
	import SkeletonTiles from './SkeletonTiles.svelte';

	interface LoadingProps {
		/** The data is still on the way. */
		pending: boolean;
		/** The screen's loading words (S-04 §8.1), e.g. `t.state.loading.ideas`. */
		label: string;
		/** The screen's skeleton shape (S-04 §8.1). */
		shape: 'shelf' | 'rows' | 'tiles' | 'story' | 'settings';
		/** How many of the shape: Discover shows 3 shelves. */
		groups?: number;
		/** Tiles per shelf, or rows, or browse tiles, or settings rows. */
		count?: number;
		layout?: 'rail' | 'grid-one-row' | 'enc-rail';
		sub?: boolean;
		/** Defaults to the phone's own connection. */
		offline?: boolean;
		children: Snippet;
	}

	let {
		pending,
		label,
		shape,
		groups = 1,
		count,
		layout = 'rail',
		sub = true,
		offline,
		children
	}: LoadingProps = $props();
	const room = roomStatus();
	const isOffline = $derived(offline ?? room.connection !== 'online');

	const shown = useDelayed(() => pending);
	// When this wait began, so the slow line counts its 5 s from the start, not from the first block.
	let since = $state(Date.now());
	$effect(() => {
		if (pending) since = Date.now();
	});
</script>

{#if !pending}
	{@render children()}
{:else if shown.current}
	<div class="loading" data-loading={shape}>
		<SlowLine label={label} since={since} offline={isOffline} />
		{#each { length: groups }, i (i)}
			{#if shape === 'shelf'}
				<SkeletonShelf count={count ?? 3} layout={layout} sub={sub} label={null} />
			{:else if shape === 'rows'}
				<SkeletonRows count={count ?? 5} sub={sub} label={null} />
			{:else if shape === 'tiles'}
				<SkeletonTiles count={count ?? 4} label={null} />
			{:else if shape === 'story'}
				<SkeletonStory label={null} />
			{:else}
				<SkeletonSettings count={count ?? 4} label={null} />
			{/if}
		{/each}
	</div>
{/if}

<style>
	.loading {
		display: grid;
		gap: var(--enc-space-lg);
	}
</style>
