<!-- RoT §3.9.7 (DL-BLD-78, #3865): an "a · b · c" line where each item is one unit and a wrapped line never starts or
  ends on a dot. The dot is each item's `::before`, hung in the margin the line pulls back, so the item that starts a
  line has its dot clipped. One item (no dot) is plain text. -->
<script lang="ts">
	import { splitDots } from '$lib/copy/sep';

	interface Props {
		text: string;
		/** The first item is the line's bold lead. */
		lead?: boolean;
	}
	let { text, lead = false }: Props = $props();
	const items = $derived(splitDots(text));
</script>

{#if items.length < 2 && !lead}{text}{:else}<span class="dl"
		><span class="in"
			>{#each items as item, i (i)}{#if i === 0 && lead}<b class="it">{item}</b>{:else}<span class="it">{item}</span
					>{/if}{/each}</span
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
	/* Atomic, so the line breaks only between items; one wider than the line still wraps inside. */
	.it {
		display: inline-block;
		max-inline-size: 100%;
	}
	.it::before {
		content: '\00b7';
		display: inline-block;
		inline-size: var(--dot);
		text-align: center;
		font-weight: var(--enc-font-weight-regular);
	}
</style>
