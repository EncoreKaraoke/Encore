<!-- A neon sign word on its plate (SHARED §3): lit is the Ring in the sign's colour, unlit is the sign's dim border
  and secondary text (the Three-States Rule). `catching` flickers it on once as it mounts (`flicker-tv`, 1.2 s of
  opacity steps, then held lit with nothing left on the layer, TV-73); reduced motion just shows it. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';

	interface SignPlateProps {
		word: 'open' | 'up-next' | 'last-call' | 'full' | 'last-song';
		lit: boolean;
		catching?: boolean;
	}

	let { word, lit, catching = false }: SignPlateProps = $props();

	const SIGN = {
		open: { text: t.tv.sign.open, colour: 'orange' },
		'up-next': { text: t.tv.sign.upNext, colour: 'cyan' },
		'last-call': { text: t.tv.sign.lastCall, colour: 'lilac' },
		full: { text: t.tv.sign.full, colour: 'pink' },
		'last-song': { text: t.tv.t03.lastSong, colour: 'lilac' }
	} as const;
	const sign = $derived(SIGN[word]);
</script>

<span
	class="sign"
	data-word={word}
	data-lit={lit ? '' : undefined}
	data-catching={catching && lit ? '' : undefined}
	style:--tube="var(--enc-color-sign-{sign.colour}-tube)"
	style:--dim="var(--enc-color-sign-{sign.colour}-dim)">{sign.text}</span
>

<style>
	.sign {
		display: inline-block;
		flex: none;
		/* SHARED sign plate: ≈ 30 tall, 20 caps (text-tv-secondary), md each side (#4248). The 30 is the one T-01, T-02
		   and T-09 lay out by (T-02's sign row is 1.875rem); 2xs above and below would make it 36.7 with the 2 px tube, so
		   the block padding is 3xs: 21.5 + 2 × 2.4 + 2 × 2 = 30.3. */
		padding: var(--enc-space-3xs) var(--enc-space-md);
		border: var(--enc-border-tv-tube) solid var(--dim);
		border-radius: var(--enc-radius-tv-sm);
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-secondary);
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
	/* Two false starts, then it holds: opacity steps only, and no fill once it ends. */
	@media (prefers-reduced-motion: no-preference) {
		/* Painted over its neighbours, so a halo that overlaps it isn't promoted with it (the layer cap, TV-71). */
		.sign[data-catching] {
			position: relative;
			z-index: 1;
			animation: catch var(--enc-motion-duration-flicker-tv) steps(1, end) 1;
		}
	}
	@keyframes catch {
		0% {
			opacity: 0;
		}
		12% {
			opacity: 1;
		}
		20% {
			opacity: 0.2;
		}
		36% {
			opacity: 1;
		}
		44% {
			opacity: 0.35;
		}
		60%,
		100% {
			opacity: 1;
		}
	}
</style>
