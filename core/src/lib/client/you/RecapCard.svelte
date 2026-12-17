<!-- G-34 §3's recap card: the label, the big line in the sign face with its colour's neon behind, the sub line, and
  the position dots. One of the rail's cards; the phone's own (02 §7 C17), not the TV's. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import type { RecapCardView } from './night';

	let { card, index, count }: { card: RecapCardView; index: number; count: number } = $props();
</script>

<article
	class="card"
	style="--c: var(--enc-color-accent-{card.colour}); --enc-glow-color: var(--c)"
	aria-label={t.you.night.cardOf(index + 1, count)}
	data-card={index}
>
	<p class="label">{card.label}</p>
	<p class="big neon-text" data-t={card.big}>{card.big}</p>
	<p class="line"><DotLine text={card.sub} /></p>
	<span class="dots" aria-hidden="true">
		{#each { length: count }, i (i)}<i class:on={i === index}></i>{/each}
	</span>
</article>

<style>
	.card {
		flex: none;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: var(--enc-space-sm);
		width: min(85%, calc(var(--enc-size-tile) * 1.7));
		min-height: calc(var(--enc-size-tile) * 1.8);
		box-sizing: border-box;
		padding: var(--enc-space-xl);
		border: var(--enc-border-tube) solid var(--c);
		border-radius: var(--enc-radius-lg);
		/* The prototype's `.scard`: the light from the top edge. */
		background: radial-gradient(90% 60% at 50% 0%, var(--enc-color-surface-raised), var(--enc-color-surface-sunken));
		box-shadow: var(--enc-glow-sm);
		scroll-snap-align: center;
		container-type: inline-size;
	}
	/* RoT §3.9.8: lines wrap at spaces; a word wider than the card is cut with "…", never split. */
	p {
		margin: 0;
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	/* The prototype's `span.small`: the card's own text colour; only the line under it is muted. */
	.label {
		font-size: var(--enc-font-size-phone-small);
	}
	/* DS-23's neon text (`neon-text`): the white line with its colour's blurred copy behind, static (no flicker, §9). */
	.big {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		/* At large text the sign face shrinks to the card, so "Brightside" (3.7 em wide) stays whole at 320 × 200 %;
		   at 100 % the cap is far above the heading size. The neon copy behind spills past the line, so it is never
		   clipped. */
		font-size: min(var(--enc-font-size-phone-heading), 26cqi);
		line-height: var(--enc-font-line-height-tight);
		overflow-x: visible;
	}
	/* Not `.sub`: ResponsiveSheet styles any `.sub` on the page globally. */
	.line {
		color: var(--enc-color-text-secondary);
	}
	.dots {
		display: flex;
		gap: var(--enc-space-2xs);
		margin-top: auto;
	}
	.dots i {
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-radius: 50%;
		background: var(--enc-color-border-strong);
	}
	.dots i.on {
		background: var(--c);
	}
</style>
