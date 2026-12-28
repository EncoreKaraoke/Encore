<!-- C3 Shelf (02 C3): a heading with See all and an optional ⋯, an optional caption tag, and the page's only sideways
  scroller (C-SHELF-02). On wide, one row of the same cards; See all has the rest. On the canvas, EncRail under a small caps label. -->
<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { ShelfId } from '$lib/contract';
	import type { SongId, SongView } from '$lib/party/types';
	import Tag from '../tag/Tag.svelte';
	import EncRail from '../rail/EncRail.svelte';
	import { inCanvas } from '../canvas';

	interface ShelfProps {
		id: ShelfId;
		title: string;
		caption?: string;
		captionIcon?: Component<{ 'aria-hidden'?: boolean | 'true' | 'false' }>;
		songs: SongView[];
		seeAll?: { href: string; label: string };
		menu?: Snippet;
		/** What ⋯ opens, inline under the heading and its tag (H-10 §3: not a popover). */
		panel?: Snippet;
		/** `enc-rail`: the next-gen rail (EncRail), as the canvas shows a shelf (AT-W-20); every song, repeats too. */
		layout: 'rail' | 'grid-one-row' | 'enc-rail';
		/** One song's C2 tile; the screen passes its own added / mine state and handlers. */
		card: Snippet<[SongView]>;
		/** Ids an earlier shelf on the page showed: hidden at ≥ 64em only (C-SHELF-03). */
		seen?: ReadonlySet<SongId>;
	}

	let { id, title, caption, captionIcon, songs, seeAll, menu, panel, layout, card, seen }: ShelfProps = $props();
	// The small caps label is the canvas's (r6 `spot-rest`); the phone's Room tab rail keeps its heading (ENC-NGRM-001).
	const canvas = inCanvas();

	const uid = $props.id();
	const wide = new MediaQuery('min-width: 64em');

	const items = $derived(
		songs.map((song, i) => ({
			song,
			dup: !!seen?.has(song.id) || songs.slice(0, i).some((s) => s.id === song.id)
		}))
	);

	// grid-one-row: as many cards as one row of the grid fits (R2-11), read from the grid's own track count.
	let list = $state<HTMLUListElement>();
	let cols = $state(Infinity);
	$effect(() => {
		const ul = list;
		if (!ul || layout !== 'grid-one-row') {
			cols = Infinity;
			return;
		}
		const ro = new ResizeObserver(() => {
			cols = getComputedStyle(ul).gridTemplateColumns.split(' ').filter(Boolean).length || Infinity;
		});
		ro.observe(ul);
		return () => ro.disconnect();
	});

	const shown = $derived.by(() => {
		let n = 0;
		return items.map(({ dup }) => {
			if (dup && wide.current && layout !== 'enc-rail') return false;
			return n++ < cols;
		});
	});
</script>

{#if shown.includes(true)}
	<!-- Empty, or on wide every song a repeat from above: no shelf, not a heading over nothing. -->
	<section class="shelf" class:label={canvas && layout === 'enc-rail'} aria-labelledby="{uid}-h" data-shelf={id}>
		<div class="head">
			<!-- An h2: a shelf sits right under Discover's h1 (#4558), and an h3 there skipped a level. -->
			<h2 id="{uid}-h">{title}</h2>
			{#if seeAll || menu}
				<span class="acts">
					{#if seeAll}<a href={seeAll.href}>{seeAll.label}</a>{/if}
					{@render menu?.()}
				</span>
			{/if}
		</div>
		{#if caption}
			<div class="cap">
				<Tag label={caption} icon={captionIcon} variant={id === 'featured-crate' ? 'host' : 'neutral'} />
			</div>
		{/if}
		{@render panel?.()}
		{#if layout === 'enc-rail'}
			<EncRail items={items.map((it, i) => ({ ...it, i }))} key={(it) => `${it.song.id}:${it.i}`}>
				{#snippet tile(it)}{@render card(it.song)}{/snippet}
			</EncRail>
		{:else}
			<!-- Keyboard focus alone leaves a card the rail half shows where it is (#4565): bring the whole card in, to its
			  own snap point, since the snap pulls a "nearest" scroll back. Not on a tap, so the rail never moves under a
			  finger. -->
			<ul
				class="rail"
				role="list"
				data-layout={layout}
				bind:this={list}
				onfocusin={(e) => {
					const li = (e.target as Element).closest('li');
					if (!li || !list || !(e.target as Element).matches(':focus-visible')) return;
					const r = li.getBoundingClientRect();
					const box = list.getBoundingClientRect();
					if (r.left < box.left || r.right > box.right) li.scrollIntoView({ block: 'nearest', inline: 'start' });
				}}
			>
				{#each items as item, i (`${item.song.id}:${i}`)}
					<li hidden={!shown[i]} data-dup={item.dup || undefined}>{@render card(item.song)}</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

<style>
	.shelf {
		display: grid;
		min-width: 0;
	}
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		flex-wrap: wrap;
		margin: 0 0 var(--enc-space-sm);
	}
	/* Drawn as the h3 it was: phone.css tracks h2 tight, h3 not. */
	h2 {
		margin: 0;
		letter-spacing: normal;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.acts {
		display: inline-flex;
		gap: var(--enc-space-md);
		align-items: center;
	}
	.acts a {
		min-height: var(--enc-size-tap-min);
		display: inline-flex;
		align-items: center;
		color: var(--enc-color-accent-add);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		text-underline-offset: 0.2em;
	}
	/* The caption takes the shelf's width and never sets it, so "Picked by {63 characters}" caps with the Tag's
	   ellipsis instead of widening the page (#3722). */
	.cap {
		contain: inline-size;
		margin: calc(var(--enc-space-xs) * -1) 0 var(--enc-space-sm);
	}
	.cap :global(.tag) {
		max-width: 100%;
	}
	.cap :global(.tag .t) {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* The canvas's rail (r6 `spot-rest`, ENC-NGW-006): the heading is a small caps label, the Line's round label's
	   (PartyLine `.rl`), See all plain at its end. */
	.label h2 {
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-regular);
		font-stretch: normal;
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	.label .head {
		align-items: center;
	}
	.label .acts a {
		text-decoration: none;
		font-weight: var(--enc-font-weight-regular);
	}
	.rail {
		list-style: none;
		display: flex;
		gap: var(--enc-space-md);
		overflow-x: auto;
		overflow-y: hidden;
		margin: 0 calc(var(--enc-space-base) * -1);
		padding: var(--enc-space-3xs) var(--enc-space-base) var(--enc-space-xs);
		scroll-snap-type: x proximity;
		scroll-padding: 0 var(--enc-space-base);
		scrollbar-width: none;
		overscroll-behavior-x: contain;
	}
	.rail::-webkit-scrollbar {
		display: none;
	}
	/* Each card is the rail's full height, as the prototype's tiles are its flex children (app.css `.rail`). */
	.rail > li {
		flex: none;
		display: flex;
		scroll-snap-align: start;
	}
	.rail[data-layout='grid-one-row'] {
		display: grid;
		grid-template-columns: repeat(auto-fill, var(--enc-size-tile-rail));
		gap: var(--enc-space-lg) var(--enc-space-md);
		overflow: visible;
		margin: 0;
		padding: var(--enc-space-3xs) 0 var(--enc-space-xs);
	}
	.rail > li[hidden] {
		display: none;
	}
	/* With a mouse, the rail shows a thin scrollbar so it can be reached. */
	@media (width >= 37.5em) and (hover: hover) {
		.rail {
			scrollbar-width: thin;
			scrollbar-color: var(--enc-color-border-strong) transparent;
		}
	}
	/* Wide: the caption is a plain meta line. */
	@media (min-width: 64em) {
		.cap :global(.tag[data-variant]) {
			background: transparent;
			border: 0;
			padding: 0;
			font-size: var(--enc-font-size-phone-small);
			color: var(--enc-color-text-secondary);
		}
		.cap :global(.tag[data-variant] svg) {
			color: var(--enc-color-text-secondary);
		}
	}
</style>
