<!-- C7 bubbles on the TV (SHARED §3): up to 8 newest people, 40 px, overlapped 12 %, each ringed in the background
  colour; one image labelled with the count. A newcomer's bubble is Ringed and named beside it while they arrive. -->
<script lang="ts">
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy/en-tv';
	import Avatar from '$lib/components/enc/avatar/Avatar.svelte';
	import { glowFlicker } from '../glow-flicker';

	interface TvBubblesProps {
		/** Newest first; only the first 8 show (TVS-23). */
		people: PersonView[];
		count: number;
		newcomer?: PersonView;
		/** D-48 `glow-flicker`: the newcomer's bubble flickers once, in the flourish slot (TVS-28c). */
		flicker?: boolean;
	}

	let { people, count, newcomer, flicker = false }: TvBubblesProps = $props();
	const shown = $derived(people.slice(0, 8));
</script>

<span class="bubbles" role="img" aria-label={t.tv.here.label(count)}>
	{#each shown as p (p.id)}
		<!-- Each colour carries its name, as the phone's bubble does (DS-06); the image reads the count. -->
		<Avatar
			person={p}
			size="2.5rem"
			text="var(--enc-font-size-tv960-secondary)"
			name={p.firstName}
			class="b"
			data-bubble
			data-new={newcomer?.id === p.id ? '' : undefined}
			{@attach glowFlicker(flicker && newcomer?.id === p.id, { slot: true })}
		/>
	{/each}
	{#if newcomer}<bdi class="nm" aria-hidden="true">{newcomer.firstName}</bdi>{/if}
</span>

<style>
	.bubbles {
		display: inline-flex;
		align-items: center;
		flex: none;
	}
	.bubbles > :global(.b) {
		box-shadow: 0 0 0 var(--enc-border-tv-tube-pressed) var(--enc-color-bg);
	}
	/* Who's here's fit hides the last ones (`fitBubbles`), which the disc's own display would otherwise override. */
	.bubbles > :global(.b[hidden]) {
		display: none;
	}
	/* 12 % of 40 px. */
	.bubbles > :global(.b + .b) {
		margin-inline-start: -0.3rem;
	}
	.bubbles > :global(.b[data-new]) {
		outline: var(--enc-border-tv-tube) solid var(--c);
		outline-offset: var(--enc-border-tv-tube);
	}
	.nm {
		margin-inline-start: var(--enc-space-xs);
		max-width: 7.5em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--enc-font-size-tv960-name);
	}
</style>
