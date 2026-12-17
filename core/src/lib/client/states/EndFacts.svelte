<!-- S-07 §3 row 4: your night inline, three rows of icon and words: what you sang (or cheered), the night line, and the
  loudest song when there is one. Every number is the server's recap (D-17). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { EndedFacts } from '$lib/client/moment/ended';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';

	let { facts }: { facts: EndedFacts } = $props();
	const loud = $derived(facts.loud && t.state.ended.loudest(facts.loud.people));
</script>

<!-- DL-BLD-78 (#4140): each line through DotLine, so a wrap never ends on a dot or splits "7 people". -->
<ul class="facts" data-region="ended-facts">
	<li><Mic aria-hidden="true" /><span><DotLine text={facts.sang} /></span></li>
	<li><People aria-hidden="true" /><span><DotLine text={facts.night} /></span></li>
	{#if facts.loud && loud}
		{@const title = facts.loud.title}
		{@const head = loud.lead}
		<!-- The title is drawn by `first`, not split, so a "·" in it can't cut the line. -->
		{#snippet loudFirst()}{head}<b>{title}</b>{/snippet}
		<li><Star aria-hidden="true" /><span><DotLine text={head + loud.tail} first={loudFirst} /></span></li>
	{/if}
</ul>

<style>
	.facts {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: var(--enc-space-md);
		list-style: none;
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		font-size: var(--enc-font-size-phone-body);
	}
	li {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		/* The prototype's rows are `p`s, which wrap `pretty` (no word alone on the last line). */
		text-wrap: pretty;
	}
	/* RoT §3.9.8: a row wraps at spaces; a word wider than the line (a long title) is cut with "…", never split. */
	li > span {
		min-width: 0;
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	li :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-cheer);
	}
	b {
		font-weight: var(--enc-font-weight-bold);
	}
</style>
