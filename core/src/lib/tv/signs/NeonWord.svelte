<!-- A neon word (SHARED §3, 04 §4.1): the text glow is one static 4 px text-shadow, and only at `sign` or `heading`
  size off the lyric stage (`stage`: T-04 and T-14). At `lyric` size, and anywhere on the stage, it has no text-shadow
  and no filter (TV-70, DL-BLD-20), so a line that repaints mid-song never repaints a glow.
  shortcut: `halo` and `hum` (one atlas sprite on ::before, its opacity humming over --enc-phase-hum) wait for the glow
  atlas (ENC-TVF-012); until then the word carries them as data attributes and requests no image. -->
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
	}

	let { text, size, glow, stage = false, halo, hum = false }: NeonWordProps = $props();

	const colour = $derived(
		typeof glow === 'number'
			? slotColour(glow)
			: glow === 'phase'
				? 'var(--enc-phase-accent)'
				: `var(--enc-color-sign-${glow}-glow)`
	);
	const glows = $derived(size !== 'lyric' && !stage);
</script>

<span
	class="word"
	data-size={size}
	data-glow={glows ? '' : undefined}
	data-halo={halo}
	data-hum={hum && halo ? '' : undefined}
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
</style>
