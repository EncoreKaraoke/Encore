<!-- D-48 `phase-crossfade` (04 §12.1, TV-52, ENC-TVX-104): the 8 s two-layer night-phase crossfade, loaded only while
  the box has it on (`extras-load.ts`); TvApp mounts it in place of the 320 ms PhaseVeil, between the backdrop and the
  scene. At a phase change the accents switch at once (the frame's `data-phase`); the backdrop holds the old phase's
  colour (`held`, so it is the old layer, opaque) and the new phase's layer fades in over it by `opacity` over
  `motion.duration.phase` (8 s). Then the backdrop takes the new colour in the same frame the layer goes, so one phase
  layer is left: the backdrop. The only TV animation over 1.5 s, and the only thing that may hold two phase layers. -->
<script lang="ts">
	import type { Phase } from '$lib/party/tv-view';
	import { durations } from '$lib/design/tokens';
	import { drawing } from '$lib/tv/extras-guard.svelte';

	let { phase, held = $bindable(null) }: { phase: Phase; held?: Phase | null } = $props();

	let fading = $state<{ to: Phase; key: number } | null>(null);
	let seen: Phase | undefined;
	$effect(() => {
		// The first paint is not a change.
		if (seen !== undefined && phase !== seen) {
			// A change mid-fade: the backdrop holds what the room was showing (the layer that was fading in has not
			// finished, so the room still mostly sees the backdrop's colour), and the new phase fades in over it.
			held ??= seen;
			fading = { to: phase, key: (fading?.key ?? 0) + 1 };
		}
		seen = phase;
	});

	/** The one fade: `opacity` only, finite, gone when it ends (TV-73). */
	function fade(node: HTMLElement) {
		const a = node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: durations.phase, easing: 'linear' });
		// D-48: the frame guard blames the extra only while a fade runs.
		const stop = drawing('phase-crossfade');
		a.onfinish = () => {
			stop();
			held = null;
			fading = null;
		};
		return () => (stop(), a.cancel());
	}
</script>

{#if fading}
	{#key fading.key}
		<div
			class="layer"
			data-phase-layer={fading.to}
			aria-hidden="true"
			style:background-color="var(--enc-phase-{fading.to}-bg)"
			style:background-position="var(--enc-tv-glow-room-{fading.to}-pos)"
			style:background-size="var(--enc-tv-glow-room-{fading.to}-size)"
			{@attach fade}
		></div>
	{/key}
{/if}

<style>
	.layer {
		position: absolute;
		inset: 0;
		pointer-events: none;
		/* TV-52: the new phase's backdrop, its colour and room glow (TV-72). */
		background-image: url('/tv/glow/atlas.webp');
		background-repeat: no-repeat;
		/* At rest it is clear; the fade ends with the layer removed, so no fill is needed (TV-73). */
		opacity: 0;
	}
</style>
