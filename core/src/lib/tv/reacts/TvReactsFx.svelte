<!-- TvReacts tiers 2-4 in the safe margins (NEW-08, ENC-NGTV-006): icons rise out of the bottom margin and up the side
  margins (AT-TV-15), the room's edge glows on the beat in the dominant kind's colour from tier 3 (AT-TV-16), and tier 4
  is the dominant kind's full-edge moment (AT-TV-17). Everything here lives outside the safe frame, so it never covers
  the lyrics or the header. No filter, blur or gradient (TV-13, TV-54): the glow is solid bands on the edges. Transform
  and opacity only; each particle runs one finite animation. Reduced motion: no particles and a still glow (AT-TV-18). -->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { Particle } from './particles';
	import type { TierView } from './tiers';
	import { GLOW_FADE_MS } from './tiers';
	import { ICON } from './icons';

	let {
		view,
		particles,
		emoji,
		beatMs = null,
		still = false
	}: {
		view: TierView;
		particles: readonly Particle[];
		/** The newest emoji sent: an emoji particle's glyph when it carries none. */
		emoji?: string;
		/** One beat of the song, for the glow's pulse and the flames' flicker; the token's 120 bpm without one. */
		beatMs?: number | null;
		/** Reduced motion. */
		still?: boolean;
	} = $props();

	const EDGES = ['t', 'r', 'b', 'l'] as const;
	/** Tier 3 glows; under reduced motion tier 2 has a faint still glow too (cheers.md §4). */
	const glow = $derived(view.tier >= 3 || (still && view.tier >= 2));
	/** The glow's tier and colour as last lit: it fades out in them over 600 ms as it ends (cheers.md, decay). */
	let lit = $state<{ tier: number; kind: string } | null>(null);
	let fading = $state(false);
	$effect(() => {
		if (glow) {
			lit = { tier: view.tier, kind: view.dominant };
			fading = false;
			return;
		}
		if (!untrack(() => lit)) return;
		fading = true;
		const id = setTimeout(() => ((lit = null), (fading = false)), GLOW_FADE_MS);
		return () => clearTimeout(id);
	});
</script>

<!-- No box of its own: each margin is its own box, drawn only while it holds a band or a particle, so tier 1 draws
  nothing and no box overlaps the running wipe (T-04 §8). -->
<div
	class="fx"
	aria-hidden="true"
	data-tv-fx
	data-tier={view.tier}
	data-kind={view.dominant}
	style:--beat={beatMs ? `${beatMs}ms` : undefined}
>
	{#each EDGES as e (e)}
		{@const mine = still ? [] : particles.filter((p) => p.edge === e)}
		{#if lit || mine.length}
			<div class="m m-{e}">
				{#if lit}
					<span
						class="glow g-{e} k-{lit.kind}"
						data-glow={lit.tier}
						data-still={still ? '' : undefined}
						data-fading={fading ? '' : undefined}
						style:--fade="{GLOW_FADE_MS}ms"
					></span>
				{/if}
				{#each mine as p (p.id)}
					{@const Icon = p.kind === 'emoji' ? null : ICON[p.kind]}
					<span
						class="pt e-{p.edge} f-{p.form} k-{p.kind} t{p.tier}"
						data-pt={p.id}
						style:--pos={p.pos}
						style:--d="{p.d}ms"
						style:--rot="{p.rot}deg"
						style:--life="{p.life}ms"
					>
						{#if p.form === 'bit'}{:else if Icon}<Icon />{:else}<span class="emoji">{p.emoji ?? emoji ?? ''}</span>{/if}
					</span>
				{/each}
			</div>
		{/if}
	{/each}
</div>

<style>
	/* No box: the margins between the screen's edge and the safe frame (TV-05: 48 / 27 px at 960) are the boxes, the
	   sides between the top and the bottom, so none overlaps the scene or another margin. */
	.fx {
		--beat: var(--enc-motion-beat-default);
		display: contents;
	}
	.m {
		position: fixed;
		z-index: 3;
		pointer-events: none;
	}
	.m-t {
		inset: 0 0 auto;
		block-size: var(--enc-size-tv-safe-y);
	}
	.m-b {
		inset: auto 0 0;
		block-size: var(--enc-size-tv-safe-y);
	}
	.m-l {
		inset: var(--enc-size-tv-safe-y) auto var(--enc-size-tv-safe-y) 0;
		inline-size: var(--enc-size-tv-safe-x);
	}
	.m-r {
		inset: var(--enc-size-tv-safe-y) 0 var(--enc-size-tv-safe-y) auto;
		inline-size: var(--enc-size-tv-safe-x);
	}

	/* ---- The edge glow: four solid bands in the margins, a tube on the screen's edge. The band is the kind's colour
	   held back by a token opacity on its ::before, so the pulse on the band itself multiplies it. ---- */
	.glow {
		--w: 0.6rem;
		--band: var(--enc-opacity-dim);
		position: absolute;
		animation: pulse var(--beat) var(--enc-motion-easing-beat) infinite alternate;
	}
	.glow::before {
		content: '';
		position: absolute;
		inset: 0;
		background: currentColor;
		opacity: var(--band);
	}
	.glow[data-glow='4'] {
		--w: 1rem;
		--band: var(--enc-opacity-muted);
	}
	.g-t {
		inset: 0 0 auto;
		block-size: var(--w);
		border-block-start: var(--enc-border-tv-tube) solid currentColor;
	}
	.g-b {
		inset: auto 0 0;
		block-size: var(--w);
		border-block-end: var(--enc-border-tv-tube) solid currentColor;
	}
	/* The sides' boxes start a margin down: their bands reach up and down to meet the top and bottom bands. */
	.g-l {
		--over: calc(var(--w) - var(--enc-size-tv-safe-y));
		inset: var(--over) auto var(--over) 0;
		inline-size: var(--w);
		border-inline-start: var(--enc-border-tv-tube) solid currentColor;
	}
	.g-r {
		--over: calc(var(--w) - var(--enc-size-tv-safe-y));
		inset: var(--over) 0 var(--over) auto;
		inline-size: var(--w);
		border-inline-end: var(--enc-border-tv-tube) solid currentColor;
	}
	/* Reduced motion: still; tier 2 faint and thin, tiers 3-4 as drawn. */
	.glow[data-still] {
		animation: none;
	}
	.glow[data-still][data-glow='2'] {
		--w: 0.4rem;
		--band: var(--enc-opacity-fill);
		border: 0;
	}
	/* Decay: the glow fades over 600 ms, then goes. */
	.glow[data-fading] {
		/* Its resting style is the fade's end, so it needs no fill (the TV bars `forwards`). */
		opacity: 0;
		animation: glow-out var(--fade) var(--enc-motion-easing-out);
	}
	@keyframes pulse {
		to {
			opacity: var(--enc-opacity-beat);
		}
	}
	@keyframes glow-out {
		from {
			opacity: 1;
		}
		to {
			opacity: 0;
		}
	}

	/* ---- The particles: centred in their margin, so a turned one still clears the frame. ---- */
	.pt {
		--sz: 1.5rem;
		position: absolute;
		display: block;
		inline-size: var(--sz);
		block-size: var(--sz);
		opacity: 0;
		/* Backwards only (the TV bars `both`): each keyframe run ends at opacity 0, the particle's own resting style. */
		animation: rise var(--life) var(--enc-motion-easing-out) var(--d) backwards;
	}
	.pt.t3 {
		--sz: 1.6rem;
	}
	.pt.t4 {
		--sz: 1.7rem;
	}
	.pt :global(svg) {
		inline-size: 100%;
		block-size: 100%;
	}
	/* `--pos` is a share of the screen's height; the side box is two margins shorter. */
	.e-l,
	.e-r {
		inset-block-start: calc(var(--pos) * (100% + 2 * var(--enc-size-tv-safe-y)) - var(--enc-size-tv-safe-y));
	}
	.e-l {
		inset-inline-start: calc(var(--enc-size-tv-safe-x) / 2 - var(--sz) / 2);
	}
	.e-r {
		inset-inline-end: calc(var(--enc-size-tv-safe-x) / 2 - var(--sz) / 2);
	}
	/* The top and bottom margins are 27 px at 960: their particles are smaller, at every tier. */
	.pt.e-b,
	.pt.e-t {
		--sz: 1.15rem;
		inset-inline-start: calc(var(--pos) * 100%);
		animation-name: float;
	}
	.e-b {
		inset-block-end: calc(var(--enc-size-tv-safe-y) / 2 - var(--sz) / 2);
	}
	.e-t {
		inset-block-start: calc(var(--enc-size-tv-safe-y) / 2 - var(--sz) / 2);
	}
	.k-clap {
		color: var(--enc-color-accent-cheer);
	}
	.k-love {
		color: var(--enc-color-accent-primary);
	}
	.k-fire {
		color: var(--enc-color-status-warn-fg);
	}
	.k-star {
		color: var(--enc-color-accent-add);
	}
	/* Again! is lime (color.hue.lime): the lime slot alias, as the header's slot (no semantic lime token). */
	.k-again {
		color: var(--enc-color-singer-5);
	}
	.k-emoji {
		color: var(--enc-color-accent-cheer);
	}
	.emoji {
		display: flex;
		align-items: center;
		justify-content: center;
		block-size: 100%;
		font-size: calc(var(--sz) * 0.8);
		line-height: 1;
	}
	/* Star's confetti: a small bar in its kind's colour. */
	.pt.f-bit {
		--sz: 0.9rem;
		inline-size: calc(var(--sz) * 0.45);
		block-size: calc(var(--sz) * 0.8);
		border-radius: var(--enc-radius-tv-xs);
		background: currentColor;
	}
	/* Again!'s lime spin: one turn over its life. */
	.f-spin {
		animation-name: spin;
	}
	/* On fire's flames: up the sides for the moment, flickering every 2 beats, a finite run. */
	.f-flame :global(svg) {
		fill: var(--enc-color-accent-cheer);
	}
	/* A flame rests lit and turned once its fade-in ends, so its fills are backwards only. */
	.pt.f-flame {
		opacity: 1;
		transform: rotate(var(--rot));
		transform-origin: 50% 100%;
		animation:
			flame-in var(--enc-motion-duration-ui) var(--enc-motion-easing-out) var(--d) backwards,
			flicker calc(var(--beat) * 2) var(--enc-motion-easing-hum) var(--d) 4 alternate;
	}
	@keyframes rise {
		from {
			transform: translateY(4rem) rotate(var(--rot));
			opacity: 0;
		}
		25% {
			opacity: 1;
		}
		80% {
			opacity: 1;
		}
		to {
			transform: rotate(var(--rot));
			opacity: 0;
		}
	}
	@keyframes float {
		from {
			transform: scale(0.4) rotate(var(--rot));
			opacity: 0;
		}
		20% {
			opacity: 1;
		}
		80% {
			opacity: 1;
		}
		to {
			transform: translateX(1.5rem) rotate(var(--rot));
			opacity: 0;
		}
	}
	@keyframes spin {
		from {
			transform: rotate(0deg) scale(0.4);
			opacity: 0;
		}
		20% {
			opacity: 1;
		}
		80% {
			opacity: 1;
		}
		to {
			transform: rotate(360deg);
			opacity: 0;
		}
	}
	@keyframes flame-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	@keyframes flicker {
		from {
			transform: rotate(var(--rot)) scaleY(1);
		}
		to {
			transform: rotate(var(--rot)) scaleY(1.12) scaleX(0.94);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pt {
			display: none;
		}
		.glow {
			animation: none;
		}
	}
</style>
