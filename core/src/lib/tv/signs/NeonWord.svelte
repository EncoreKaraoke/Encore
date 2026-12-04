<!-- A neon word (SHARED §3, 04 §4.1): the text glow is one static 4 px text-shadow, and only at `sign` or `heading`
  size off the lyric stage (`stage`: T-04 and T-14). At `lyric` size, and anywhere on the stage, it has no text-shadow
  and no filter (TV-70, DL-BLD-20), so a line that repaints mid-song never repaints a glow. `dim` is the sign's off
  colour (R4C-04: no halo, no hum). The halo is one soft light on ::before; `hum` breathes its opacity over
  --enc-phase-hum, a compositor loop (TVS-10b, TVS-27).
  shortcut: the halo is a gradient, no image, until the glow atlas's sprite lands (ENC-TVF-012). -->
<script lang="ts">
	import type { Slot } from '$lib/contract';
	import { slotColour } from '$lib/components/enc/singer/singer';

	interface NeonWordProps {
		text: string;
		size: 'sign' | 'lyric' | 'heading';
		glow: 'pink' | 'cyan' | 'orange' | 'lilac' | 'phase' | Slot;
		/** On T-04 or T-14: no text glow at any size. */
		stage?: boolean;
		halo?: 'pill' | 'plate' | 'circle';
		hum?: boolean;
		/** The sign switched off: its dim colour, and no halo or hum. */
		dim?: boolean;
	}

	let { text, size, glow, stage = false, halo, hum = false, dim = false }: NeonWordProps = $props();

	const colour = $derived(
		typeof glow === 'number'
			? slotColour(glow)
			: glow === 'phase'
				? 'var(--enc-phase-accent)'
				: `var(--enc-color-sign-${glow}-${dim ? 'dim' : 'glow'})`
	);
	const glows = $derived(size !== 'lyric' && !stage);
	const lit = $derived(!dim && glows);
</script>

<span
	class="word"
	data-size={size}
	data-glow={glows ? '' : undefined}
	data-halo={lit ? halo : undefined}
	data-hum={hum && halo && lit ? '' : undefined}
	style:--enc-glow-color={colour}>{text}</span
>

<style>
	.word {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-tight);
		color: var(--enc-color-text-primary);
	}
	[data-size='sign'] {
		font-size: var(--enc-font-size-tv960-sign);
	}
	[data-size='heading'] {
		font-size: var(--enc-font-size-tv960-heading);
	}
	[data-size='lyric'] {
		font-size: var(--enc-font-size-tv960-lyric);
	}
	/* glow-tv's neon-text: painted once, never animated. */
	[data-glow] {
		text-shadow: 0 0 0.25rem var(--enc-glow-color);
	}
	/* The halo: one light behind the word, at the phase's glow strength (TV-19). */
	[data-halo] {
		position: relative;
		display: inline-block;
		isolation: isolate;
	}
	[data-halo]::before {
		content: '';
		position: absolute;
		inset: -0.25em -0.35em;
		z-index: -1;
		border-radius: var(--enc-radius-tv-row);
		background: radial-gradient(
			closest-side,
			color-mix(in srgb, var(--enc-glow-color) calc(35% * var(--enc-phase-glow-strength, 1)), transparent),
			transparent
		);
		pointer-events: none;
	}
	[data-halo='pill']::before,
	[data-halo='circle']::before {
		border-radius: var(--enc-radius-tv-pill);
	}
	@media (prefers-reduced-motion: no-preference) {
		[data-hum]::before {
			animation: hum var(--enc-phase-hum, var(--enc-motion-duration-hum)) var(--enc-motion-easing-hum) infinite
				alternate;
		}
	}
	@keyframes hum {
		from {
			opacity: 1;
		}
		to {
			opacity: 0.55;
		}
	}
</style>
