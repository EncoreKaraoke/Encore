<!-- ENC-NGF-006 EncHero (shell.md §2; NG-036): the top of a tab, edge to edge, fading into the page for its last 18 %.
  The room's stage light, with a pink glow, or with a singer's colour dimmed (`tint`, the You and Profile heroes). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Slot } from '$lib/contract';

	interface Props {
		/** A singer slot: the glow is that colour at 30 % (GAP-10's `color.singer.N.dim`). */
		tint?: Slot;
		children: Snippet;
	}
	let { tint, children }: Props = $props();
</script>

<div class="enc-hero" data-tint={tint} style:--tint={tint ? `var(--enc-color-singer-${tint})` : undefined}>
	{@render children()}
</div>

<style>
	/* Out to the screen's edges through the page's padding (wf.css `.bhero.fade`), on the room's stage light. */
	.enc-hero {
		--glow: var(--enc-color-sign-pink-dim);
		position: relative;
		isolation: isolate;
		overflow: clip;
		margin: 0 calc(-1 * var(--enc-space-base));
		padding: var(--enc-space-base) var(--enc-space-base) var(--enc-space-xl);
		background-color: var(--enc-phase-room-glow);
	}
	/* The glow (proto.css `.bhero`: an ellipse 90 % × 120 % at 85 % 20 %, gone by 60 %), drawn as a box that size
	   so its gradient needs no raw stops. */
	.enc-hero::before {
		content: '';
		position: absolute;
		z-index: -1;
		left: 31%;
		top: -52%;
		width: 108%;
		height: 144%;
		background: radial-gradient(closest-side, var(--glow), transparent);
		pointer-events: none;
	}
	/* shortcut: GAP-10's dim singer tokens (the slot colour at 30 %) aren't in tokens.css yet (ENC-NGF-002); the
	   slot colour held back by opacity.dim stands in until they are. */
	.enc-hero[data-tint] {
		--glow: var(--tint);
	}
	.enc-hero[data-tint]::before {
		opacity: var(--enc-opacity-dim);
	}
	/* The last 18 % fades into the page. */
	.enc-hero::after {
		content: '';
		position: absolute;
		z-index: -1;
		inset: auto 0 0;
		height: 18%;
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg));
		pointer-events: none;
	}
</style>
