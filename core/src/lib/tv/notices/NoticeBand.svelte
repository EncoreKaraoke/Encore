<!-- T-06 Notice band (screens/tv/T-06): one short sentence across the top of whatever is showing, naming who did it:
  a skip, a pause, a song that couldn't play, the TV back online. A flat plate in its kind's colours with a
  3 px edge: no blur, no shadow. It fades in once over 320 ms (`ui`) and unmounts with no exit; never focusable. It has
  no role: TvApp's status line, mounted all along, says `bandText` (#4756). Which band and for how long is `bandAt`'s
  (queue.ts) and TvApp's. -->
<script module lang="ts">
	import { t } from '$lib/copy/en-tv';
	import type { Band } from './queue';

	/** The band's sentence as plain text, the chip as its first name: what TvApp's status line says. */
	export function bandText(band: Band): string {
		const name = band.by?.firstName;
		const say = t.tv.band;
		if (band.kind === 'skipped') return say.skipped(name).join('');
		if (band.kind === 'paused') return say.paused(name).join('');
		if (band.kind === 'failed') return say.failed(name);
		return say.back;
	}
</script>

<script lang="ts">
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import { onMount } from 'svelte';
	import { durations } from '$lib/design/tokens';
	import { motion } from '$lib/design/motion';
	import TvChip from '../chips/TvChip.svelte';
	import { flourish } from '../frame';

	let { band }: { band: Band } = $props();

	// T-06 §8, TVS-28b (#4953): the fade is the screen's one flourish, so it takes the slot and a cheer in flight
	// gives way; T-04 stays at its 4 layers.
	onMount(() => {
		if (!motion.reduced) flourish.take(durations.ui);
	});

	const ICON = { skipped: Skip, paused: Pause, failed: Alert, back: Check };
	const Icon = $derived(ICON[band.kind]);
	const chipAt = $derived(band.by ? 'chip' : undefined);
</script>

{#snippet chip()}
	{#if band.by}<TvChip person={band.by} size="sm" />{/if}
{/snippet}

<div class="band" data-band={band.kind} data-region="band">
	<div class="row">
		<Icon aria-hidden="true" class="ic" />
		<p class="say">
			{#if band.kind === 'skipped'}
				{#each t.tv.band.skipped(chipAt) as part, i (i)}{#if part === 'chip'}{@render chip()}{:else}{part}{/if}{/each}
			{:else if band.kind === 'paused'}
				{#each t.tv.band.paused(chipAt) as part, i (i)}{#if part === 'chip'}{@render chip()}{:else}{part}{/if}{/each}
			{:else if band.kind === 'failed' && band.by}
				<!-- §3: a plain first name, isolated and capped as a chip's is. -->
				{@const name = band.by.firstName}<bdi class="nm">{name}</bdi>{t.tv.band.failed(name).slice(name.length)}
			{:else if band.kind === 'failed'}
				{t.tv.band.failed()}
			{:else}
				{t.tv.band.back}
			{/if}
		</p>
	</div>
</div>

<style>
	/* T-06 §3: 0 → 75 across the whole frame, the content row inside the safe frame (x 48 → 912, y 27 → 69). */
	.band {
		position: absolute;
		inset: 0 0 auto 0;
		block-size: calc(var(--enc-size-tv-safe-y) + 3rem);
		box-sizing: border-box;
		padding: var(--enc-size-tv-safe-y) var(--enc-size-tv-safe-x) 0;
		background: var(--fill);
		color: var(--text);
		border-block-end: var(--enc-border-tv-tube-pressed) solid var(--edge);
		contain: layout paint;
		--fill: var(--enc-color-status-info-plate);
		--text: var(--enc-color-text-primary);
		--edge: var(--enc-color-status-info-fg);
	}
	@media (prefers-reduced-motion: no-preference) {
		.band {
			animation: band-in var(--enc-motion-duration-ui) var(--enc-motion-easing-out) 1;
		}
	}
	@keyframes band-in {
		from {
			opacity: 0;
		}
	}
	[data-band='paused'] {
		--fill: var(--enc-color-status-warn-plate);
		--text: var(--enc-color-status-warn-fg);
		--edge: var(--enc-color-status-warn-fg);
	}
	[data-band='failed'] {
		--fill: var(--enc-color-status-error-plate);
		--text: var(--enc-color-status-error-text);
		--edge: var(--enc-color-status-error-fg);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		block-size: 2.625rem;
		min-inline-size: 0;
	}
	.row :global(.ic) {
		flex: none;
		inline-size: 2rem;
		block-size: 2rem;
		color: var(--edge);
	}
	[data-band='paused'] .row :global(.ic),
	[data-band='failed'] .row :global(.ic) {
		color: var(--text);
	}
	/* One line; the sentence ellipsizes only as a last resort (the names are already capped). */
	.say {
		min-inline-size: 0;
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-tv960-name);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.say :global(.chip) {
		vertical-align: middle;
	}
	/* TV-09's cap, as TvChip's name: 7.5 em, then "…". */
	.nm {
		display: inline-block;
		max-inline-size: 7.5em;
		overflow: hidden;
		text-overflow: ellipsis;
		vertical-align: bottom;
	}
</style>
