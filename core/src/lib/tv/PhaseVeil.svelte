<!-- TVS-07, TV-26, T-09 §8 base: a phase change repaints the backdrop at once (its colour is the root's own), and
  this one scene veil in the old phase's colour fades out over `ui` (320 ms) on top of it all, then unmounts. One promoted
  layer for a third of a second; reduced motion swaps. A timeout ends it, never a frame. There is no backdrop
  deferral for a phase patch mid-song (DL-BLD-24(3), TVS-07): the server never switches the phase mid-song (#5271 nit 31).
  shortcut: the `phase-crossfade` extra's 8 s two-layer form comes with that extra (ENC-TVX). -->
<script lang="ts">
	import type { Phase } from '$lib/party/tv-view';

	let { phase }: { phase: Phase } = $props();

	/** How long the veil lives: `--enc-motion-duration-ui`. */
	const VEIL_MS = 320;

	let veil = $state<{ from: Phase; key: number } | null>(null);
	let seen: Phase | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		// The first paint is not a change.
		if (seen !== undefined && phase !== seen) {
			veil = { from: seen, key: (veil?.key ?? 0) + 1 };
			clearTimeout(timer);
			timer = setTimeout(() => (veil = null), VEIL_MS);
		}
		seen = phase;
	});
	$effect(() => () => clearTimeout(timer));
</script>

{#if veil}
	{#key veil.key}
		<div class="veil" data-veil={veil.from} aria-hidden="true" style:background="var(--enc-phase-{veil.from}-bg)"></div>
	{/key}
{/if}

<style>
	.veil {
		position: absolute;
		inset: 0;
		pointer-events: none;
		/* At rest it is clear, so the end of the fade needs no fill (TV-73). */
		opacity: 0;
	}
	@media (prefers-reduced-motion: no-preference) {
		.veil {
			animation: veil var(--enc-motion-duration-ui) var(--enc-motion-easing-out) 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.veil {
			display: none;
		}
	}
	@keyframes veil {
		from {
			opacity: 1;
		}
		to {
			opacity: 0;
		}
	}
</style>
