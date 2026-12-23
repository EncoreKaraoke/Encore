<!-- ENC-NGF-006 tile rail (shell.md, the prototype's `.rail`): 3.5 tiles across, the half tile at the right edge as
  the hint there is more (NG-045). It scrolls sideways and bleeds into the page's right padding. A tile is
  (screen − padding − 3 gaps) ÷ 3.5, read off the rail's own width, and handed to its tiles as size.tile-rail, so a
  SongCard tile (with `corner`, NG-046) sizes its art and its ＋ from it. -->
<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';

	interface Props {
		items: readonly T[];
		key: (item: T) => string;
		tile: Snippet<[T]>;
		/** What the rail holds, for a list with no visible heading over it. */
		label?: string;
	}
	let { items, key, tile, label }: Props = $props();
</script>

<ul class="rail" role="list" aria-label={label} data-rail>
	{#each items as item (key(item))}
		<li>{@render tile(item)}</li>
	{/each}
</ul>

<style>
	.rail {
		list-style: none;
		display: flex;
		gap: var(--enc-space-sm);
		overflow-x: auto;
		overflow-y: hidden;
		/* Bleeds into the page's right padding, so the half tile meets the screen's edge. */
		margin: 0 calc(var(--enc-space-base) * -1) 0 0;
		padding: 0 var(--enc-space-base) var(--enc-space-3xs) 0;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
		overscroll-behavior-x: contain;
		container-type: inline-size;
		/* 100cqi is the content box: the screen less both paddings. Add one back and take the 3 gaps away. */
		--enc-size-tile-rail: calc((100cqi + var(--enc-space-base) - var(--enc-space-sm) * 3) / 3.5);
	}
	.rail::-webkit-scrollbar {
		display: none;
	}
	.rail > li {
		flex: none;
		display: flex;
		width: var(--enc-size-tile-rail);
		scroll-snap-align: start;
	}
</style>
