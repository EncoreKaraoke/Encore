<!-- D-48 `hype-meter` (SHARED §13.1, DL-BLD-51, ENC-TVX-105): on T-04's cheer lane, loaded only while the box has it
  on (`extras-load.ts`). A thin meter on the lane's inner edge, filled by the cheers and falling back over about 4 s,
  written as a `scaleY` step at most 4 times a second (no animation, so no layer of its own); and, at a full meter,
  "The room loves this!" once at the top of the lane, `scale` + `opacity` over 1.5 s on a solid plate, then not again
  for 20 s. The flare takes the screen's one flourish slot while it runs, so a cheer chip waits; it waits for, and
  yields to, Get ready's brighten (TVS-28b). -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { ReactionBurst } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import { flourish, onFrame } from '../../frame';
	import { createHype, FLARE_MS } from './level';

	let { recent = [] }: { recent?: readonly ReactionBurst[] } = $props();

	const reduced = new MediaQuery('prefers-reduced-motion: reduce', false);
	// What the screen painted with is history: a reload fills nothing.
	const hype = createHype(untrack(() => recent));
	$effect(() => {
		const bursts = recent;
		untrack(() => hype.offer(bursts, performance.now()));
	});

	let fill: HTMLElement | undefined = $state();
	let flaring = $state(false);
	let flareEnd: ReturnType<typeof setTimeout> | undefined;
	// Get ready's brighten taking the slot mid-flare ends the flare at once (it yields, TVS-28b).
	const yieldFlare = () => {
		clearTimeout(flareEnd);
		flaring = false;
	};
	$effect(() => {
		const el = fill;
		if (!el) return;
		let shown = -1;
		const stop = onFrame(
			(now) => {
				// Steps of a twentieth, so a quiet meter writes nothing at all.
				const step = Math.round(hype.level(now) * 20) / 20;
				if (step !== shown) el.style.transform = `scaleY(${(shown = step)})`;
				// While the brighten runs the flare waits: a full meter is still owed, and flares once it ends.
				if (!flaring && !flourish.mustShow(now) && hype.flare(now)) {
					flourish.take(FLARE_MS, yieldFlare, now);
					flaring = true;
					flareEnd = setTimeout(() => {
						flourish.release(yieldFlare);
						flaring = false;
					}, FLARE_MS);
				}
			},
			{ fps: 4 }
		);
		return () => {
			stop();
			clearTimeout(flareEnd);
			flourish.release(yieldFlare);
		};
	});

	/** The flare's one flight: transform and opacity only, finite; under reduced motion it simply shows. */
	function flare(node: HTMLElement) {
		if (reduced.current) return;
		const a = node.animate(
			[
				{ transform: 'scale(0.8)', opacity: 0 },
				{ transform: 'scale(1)', opacity: 1, offset: 0.2 },
				{ transform: 'scale(1)', opacity: 1, offset: 0.8 },
				{ transform: 'scale(1.05)', opacity: 0 }
			],
			{ duration: FLARE_MS, easing: 'ease-out' }
		);
		return () => a.cancel();
	}
</script>

<span class="meter" data-hype="meter"><span class="fill" bind:this={fill}></span></span>
{#if flaring}
	<span class="flare" data-hype="flare" {@attach flare}>{t.tv.cheer.peak}</span>
{/if}

<style>
	/* The lane's inner edge, its full height (DL-BLD-51). */
	.meter {
		position: absolute;
		inset-block: 0;
		inset-inline-start: 0;
		inline-size: var(--enc-space-2xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-border-subtle);
		overflow: hidden;
	}
	.fill {
		position: absolute;
		inset: 0;
		background: var(--enc-color-accent-cheer);
		transform-origin: 50% 100%;
		transform: scaleY(0);
	}
	/* A solid, high-contrast plate at the top of the lane. */
	.flare {
		position: absolute;
		inset-block-start: 0;
		inset-inline: var(--enc-space-xs) 0;
		padding: var(--enc-space-2xs) var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-accent-cheer);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-snug);
		text-align: center;
		transform-origin: 50% 0;
	}
</style>
