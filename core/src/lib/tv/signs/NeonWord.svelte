<!-- A neon word (SHARED §3, 04 §4.1): the text glow is one static 4 px text-shadow, and only at `sign` or `heading`
  size off the lyric stage (`stage`: T-04 and T-14). At `lyric` size, and anywhere on the stage, it has no text-shadow
  and no filter (TV-70, DL-BLD-20), so a line that repaints mid-song never repaints a glow. `dim` is the sign's off
  colour (R4C-04: no halo, no hum). The halo is ::before, painted with the glow atlas's cell for its sign colour and
  shape (TV-54; `phase` is the phase's lead colour); a singer colour has no halo cell, so it lights nothing (TVS-10).
  `hum` breathes its opacity over --enc-phase-hum, a compositor loop (TVS-10b, TVS-27).
  With `flicker` (D-48 `glow-flicker`), the halo flickers once as the word arrives, replacing its hum for 1.2 s. -->
<script lang="ts">
	import type { Slot } from '$lib/contract';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import { glowFlicker } from '../glow-flicker';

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
		/** At most this many lines, then "…" (T-10's crate name), clamped inside the halo so the halo is never cut. */
		lines?: number;
		/** D-48 `glow-flicker` is on: the halo flickers once as the word arrives, over its hum (T-10, T-11). */
		flicker?: boolean;
	}

	let {
		text,
		size,
		glow,
		stage = false,
		halo,
		hum = false,
		dim = false,
		lines,
		flicker = false
	}: NeonWordProps = $props();

	const colour = $derived(
		typeof glow === 'number'
			? slotColour(glow)
			: glow === 'phase'
				? 'var(--enc-phase-accent)'
				: `var(--enc-color-sign-${glow}-${dim ? 'dim' : 'glow'})`
	);
	const glows = $derived(size !== 'lyric' && !stage);
	// The halo and its hum are not a text glow, so they light at any size off the stage (T-02's "mic free", T-11's title).
	const lit = $derived(!dim && !stage);
	const cell = $derived(halo && typeof glow === 'string' ? `--enc-tv-glow-halo-${glow}-${halo}` : undefined);
</script>

<span
	class="word"
	data-size={size}
	data-glow={glows ? '' : undefined}
	data-halo={lit ? halo : undefined}
	data-hum={hum && halo && lit ? '' : undefined}
	style:--enc-glow-color={colour}
	style:--enc-tv-halo-pos={cell && lit ? `var(${cell}-pos)` : undefined}
	style:--enc-tv-halo-size={cell && lit ? `var(${cell}-size)` : undefined}
	{@attach glowFlicker(flicker && !!halo && lit, { pseudo: '::before' })}
	>{#if lines}<span class="lines" style:--lines={lines}>{text}</span>{:else}{text}{/if}</span
>

<style>
	.lines {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: var(--lines);
		line-clamp: var(--lines);
	}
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
	/* `fit-content`: in a flex column the word would stretch to the column, and its halo with it (#3854). */
	[data-halo] {
		position: relative;
		display: inline-block;
		width: fit-content;
		max-width: 100%;
		isolation: isolate;
	}
	/* The atlas cell, stretched over the word and the shadow's reach (glow/atlas.css); no gradient or blur (TV-54). */
	[data-halo]::before {
		content: '';
		position: absolute;
		z-index: -1;
		inset: var(--enc-tv-glow-halo-inset);
		background: url('/tv/glow/atlas.webp') no-repeat var(--enc-tv-halo-pos) / var(--enc-tv-halo-size);
		pointer-events: none;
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
