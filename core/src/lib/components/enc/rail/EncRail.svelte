<!-- ENC-NGF-006 EncRail (shell.md §2, §4; NG-045, NG-046): 3.5 tiles across, scrolling sideways, bleeding off the
  right edge, so the half tile is the hint there is more. A tile is the caller's (a SongCard tile, a playlist): its
  width is the rail's `--enc-size-tile-rail`, from the column's own width, so the ratio holds at any phone width. A
  SongCard's Add becomes the 28 px corner ＋, its tap area still 44 px. -->
<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';

	interface Props {
		items: T[];
		key: (item: T) => string;
		tile: Snippet<[T]>;
		/** The rail's name for a screen reader, when the heading above doesn't give it one. */
		label?: string;
	}
	let { items, key, tile, label }: Props = $props();

	let list = $state<HTMLUListElement>();
</script>

<div class="enc-rail">
	<!-- Keyboard focus brings a half-shown tile fully in, as Shelf's rail does (#4565); never on a tap. -->
	<ul
		class="rail"
		data-rail
		role="list"
		aria-label={label}
		bind:this={list}
		onfocusin={(e) => {
			const li = (e.target as Element).closest('li');
			if (!li || !list || !(e.target as Element).matches(':focus-visible')) return;
			const r = li.getBoundingClientRect();
			const box = list.getBoundingClientRect();
			if (r.left < box.left || r.right > box.right) li.scrollIntoView({ block: 'nearest', inline: 'start' });
		}}
	>
		{#each items as item (key(item))}
			<li>{@render tile(item)}</li>
		{/each}
	</ul>
</div>

<style>
	/* The column, from the page's left padding to its right one; the rail runs on past the right one to the screen's
	   edge (`space.base`). */
	.enc-rail {
		container-type: inline-size;
		min-width: 0;
	}
	/* Three gaps and three and a half tiles fill the column plus its right bleed (wf.css `.rail > *`); a wider column
	   shows 4.5 from 34rem and 5.5 from 46rem (AT-W-20), so a tile stays about its phone size. */
	.rail {
		--gap: var(--enc-space-sm);
		--bleed: var(--enc-space-base);
		--n: 3.5;
		--enc-size-tile-rail: calc((100cqi + var(--bleed) - (var(--n) - 0.5) * var(--gap)) / var(--n));
		/* shortcut: 28 px has no token yet (wf.css `.tile .plus`); move to one if the tokens gain it. */
		--plus: 1.75rem;
		list-style: none;
		display: flex;
		gap: var(--gap);
		overflow-x: auto;
		overflow-y: hidden;
		margin: 0 calc(-1 * var(--enc-space-base)) 0 0;
		padding: var(--enc-space-3xs) var(--enc-space-base) var(--enc-space-xs) 0;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
		overscroll-behavior-x: contain;
	}
	@container (width >= 34rem) {
		.rail {
			--n: 4.5;
		}
	}
	@container (width >= 46rem) {
		.rail {
			--n: 5.5;
		}
	}
	/* The canvas's centre column ends at the Line pane: the half tile is cut at the column's edge, not the screen's. */
	:global(.enc-canvas) .rail {
		--bleed: 0px;
		margin-inline-end: 0;
		padding-inline-end: 0;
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
	/* NG-046: the corner ＋ is 28 px inside the art's corner, and the button is still the 44 px tap area: a clear border
	   is the margin, and the fill stops at the 28 px circle (`padding-box`). A kind's own ring is drawn inside it. */
	.rail :global(.tile .add) {
		--edge: calc((var(--enc-size-tap-min) - var(--plus)) / 2);
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		border: var(--edge) solid transparent;
		background-clip: padding-box;
		top: calc(var(--enc-size-tile-rail) - var(--plus) - var(--enc-space-2xs) - var(--edge));
		right: calc(var(--enc-space-2xs) - var(--edge));
		box-shadow: none;
	}
	.rail :global(.tile .add[data-kind='add']) {
		filter: drop-shadow(0 0 var(--enc-glow-blur-tube) var(--enc-color-accent-add));
	}
	.rail :global(.tile .add[data-kind='prep']) {
		box-shadow: inset 0 0 0 var(--enc-border-tube) var(--enc-color-accent-add);
	}
	.rail :global(.tile .add:disabled) {
		box-shadow: inset 0 0 0 var(--enc-border-tube) var(--enc-color-border-strong);
	}
	.rail :global(.tile .add[data-kind='mine']) {
		box-shadow: inset 0 0 0 var(--enc-border-line) var(--enc-color-status-ok-fg);
	}
	/* A corner ＋ stays a circle: "✓ Added" as a pill would leave the tile (its label still says Added). */
	.rail :global(.tile .add[data-pill]) {
		padding: 0;
		justify-content: center;
	}
	.rail :global(.tile .add[data-pill] .word) {
		display: none;
	}
	/* Add's press shrink would shrink the tap area with it, and a tap near its edge would end outside and add nothing:
	   the corner ＋ dims instead. */
	.rail :global(.tile .add:active) {
		transform: none;
		filter: brightness(0.8);
	}
	.rail :global(.tile .add svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
