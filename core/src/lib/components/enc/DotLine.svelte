<!-- RoT §3.9.7 (DL-BLD-78, #3865): an "a · b · c" line where each item is one unit and a wrapped line never starts or
  ends on a dot. The dot is each item's `::before`, hung in the margin the line pulls back, so the item that starts a
  line has its dot clipped. One item (no dot) is plain text. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { splitDots } from '$lib/text/dots';

	interface Props {
		text: string;
		/** The first item is the line's bold lead. */
		lead?: boolean;
		/** Draws the first item in place of its text, for one with markup inside (S-07's bold title). */
		first?: Snippet;
		/** Draws the last item in place of its text (C-24's bold minutes, G-10's bold "might not make it"). */
		last?: Snippet;
	}
	let { text, lead = false, first, last }: Props = $props();
	const items = $derived(splitDots(text));
</script>

{#if items.length < 2 && !lead && !first && !last}{text}{:else}<span class="dl"
		><span class="in"
			>{#each items as item, i (i)}{#if i === 0 && first}<span class="it">{@render first()}</span
					>{:else if i === 0 && lead}<b class="it">{item}</b>{:else if i === items.length - 1 && last}<span class="it"
						>{@render last()}</span
					>{:else}<span class="it">{item}</span>{/if}{/each}</span
		></span
	>{/if}

<style>
	.dl {
		--dot: 0.8em;
		display: block;
		overflow-x: clip;
	}
	.in {
		display: block;
		margin-inline-start: calc(-1 * var(--dot));
	}
	/* Atomic, so the line breaks only between items; one wider than the line still wraps inside at its spaces, its
	   later lines starting after the dot's padding rather than in the clipped margin. RoT §3.9.8: a word wider than
	   the item is cut here with "…", never split; the clip sits on the item, whose own lines hold the text. */
	.it {
		position: relative;
		display: inline-block;
		box-sizing: border-box;
		max-inline-size: 100%;
		padding-inline-start: var(--dot);
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	/* A space for alt text: a reader never says the dot, so the clipped one can't open a description or toast with "·",
	   and a name made from the line keeps its items apart ("made 1 worker", not "made1 worker": SC 2.5.3, #5154). */
	.it::before {
		content: '\00b7';
		content: '\00b7' / ' ';
		position: absolute;
		inset-inline-start: 0;
		inline-size: var(--dot);
		text-align: center;
		font-weight: var(--enc-font-weight-regular);
	}
</style>
