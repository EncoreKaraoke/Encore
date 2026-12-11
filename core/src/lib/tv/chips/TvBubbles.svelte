<!-- C7 bubbles on the TV (SHARED §3): up to 8 newest people, 40 px, overlapped 12 %, each ringed in the background
  colour; one image labelled with the count. A newcomer's bubble is Ringed and named beside it while they arrive. -->
<script lang="ts">
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy/en-tv';
	import { personInitial, slotColour } from '$lib/components/enc/singer/singer';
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
		<span
			class="b"
			data-bubble
			data-new={newcomer?.id === p.id ? '' : undefined}
			style:--c={slotColour(p.slot)}
			{@attach glowFlicker(flicker && newcomer?.id === p.id, { slot: true })}
			><span aria-hidden="true">{personInitial(p)}</span><span class="vh">{p.firstName}</span></span
		>
	{/each}
	{#if newcomer}<bdi class="nm" aria-hidden="true">{newcomer.firstName}</bdi>{/if}
</span>

<style>
	.bubbles {
		display: inline-flex;
		align-items: center;
		flex: none;
	}
	.b {
		display: inline-grid;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		border-radius: 50%;
		background: var(--c);
		box-shadow: 0 0 0 0.1875rem var(--enc-color-bg);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-black);
	}
	/* Who's here's fit hides the last ones (`fitBubbles`), which this box's own display would otherwise override. */
	.b:global([hidden]) {
		display: none;
	}
	/* 12 % of 40 px. */
	.b + .b {
		margin-inline-start: -0.3rem;
	}
	.b[data-new] {
		outline: var(--enc-border-tv-tube) solid var(--c);
		outline-offset: var(--enc-border-tv-tube);
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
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
