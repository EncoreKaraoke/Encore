<!-- A neon sign word on its plate (SHARED §3): lit is the Ring in the sign's colour, unlit is the sign's dim border
  and secondary text (the Three-States Rule). shortcut: `catching` (one `flicker-tv`) waits for T-09's task. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';

	interface SignPlateProps {
		word: 'open' | 'up-next' | 'last-call' | 'full';
		lit: boolean;
	}

	let { word, lit }: SignPlateProps = $props();

	const SIGN = {
		open: { text: t.tv.sign.open, colour: 'orange' },
		'up-next': { text: t.tv.sign.upNext, colour: 'cyan' },
		'last-call': { text: t.tv.sign.lastCall, colour: 'lilac' },
		full: { text: t.tv.sign.full, colour: 'pink' }
	} as const;
	const sign = $derived(SIGN[word]);
</script>

<span
	class="sign"
	data-word={word}
	data-lit={lit ? '' : undefined}
	style:--tube="var(--enc-color-sign-{sign.colour}-tube)"
	style:--dim="var(--enc-color-sign-{sign.colour}-dim)">{sign.text}</span
>

<style>
	.sign {
		display: inline-block;
		flex: none;
		padding: var(--enc-space-3xs) var(--enc-space-sm);
		border: var(--enc-border-tv-tube) solid var(--dim);
		border-radius: var(--enc-radius-tv-sm);
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-bold);
		text-transform: uppercase;
		white-space: nowrap;
	}
	/* The Ring: no blur; the phase dims the outline (TV-19). */
	.sign[data-lit] {
		border-color: var(--tube);
		outline: var(--enc-border-tv-hairline) solid
			color-mix(in srgb, var(--tube) calc(40% * var(--enc-phase-glow-strength, 1)), transparent);
		outline-offset: var(--enc-border-tv-tube);
		color: var(--enc-color-text-primary);
	}
</style>
