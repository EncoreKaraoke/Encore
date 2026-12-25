<!-- Now's cheers row (ENC-NGNOW-006, NEW-01): your last 4 different cheers, seeded with the built-ins, then ⋯ for the
  Cheers picker. A tap is one cheer and a press held streams them, with the combo's "×N" (NEW-08); the pressed one
  shows a halo. No toast per cheer. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import ComboBadge from './ComboBadge.svelte';
	import { comboOn } from './cheer-stream.svelte';
	import { holdToCheer, useCheerStream } from './useCheerStream.svelte';
	import { t } from '$lib/copy';
	import type { SentCheer } from '$lib/party/types';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import More from '$lib/components/enc/icons/More.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { durations } from '$lib/design/tokens';
	import type { Reaction } from './ReactionsAccordion.svelte';
	import { cheerKey, cheerLabel, cheerRow, sameCheer } from './cheer-row';

	let {
		recent = [],
		roomReaction = null,
		name,
		offline = false,
		onsend,
		onmore
	}: {
		/** `me.recentCheers`: absent before your first cheer. */
		recent?: readonly SentCheer[];
		/** The room's latest reaction (`roomReactionOf`): its tile, or ⋯ when it isn't in the row, pulses once. */
		roomReaction?: Reaction | null;
		/** The singer's first name, for each button's name. */
		name: string;
		/** G-27 §5: shown, not pressable. */
		offline?: boolean;
		/** Sends `n` of `c`. */
		onsend: (c: SentCheer, n: number) => void;
		onmore: () => void;
	} = $props();

	const ICON: Record<Exclude<SentCheer['kind'], 'emoji'>, Component> = {
		clap: Clap,
		love: Heart,
		fire: Flame,
		star: Star,
		again: Restart
	};
	const row = $derived(cheerRow(recent));
	const stream = useCheerStream();
	let pressed = $state<SentCheer | null>(null);

	const send = (c: SentCheer) => (n: number) => {
		pressed = c;
		onsend(c, n);
	};

	// As the drawer's accordion: the room switched to a reaction, so its tile pulses once, never twice in a row.
	let pulse = $state<Reaction | null>(null);
	let lastPulse: Reaction | null = null;
	$effect(() => {
		const r = roomReaction;
		if (!r || r === lastPulse) return;
		lastPulse = r;
		pulse = r;
		const id = setTimeout(() => (pulse = null), durations.ui);
		return () => clearTimeout(id);
	});
	const pulseMore = $derived(pulse !== null && !row.some((c) => c.kind === pulse));
</script>

<div class="cheers" role="group" aria-label={t.cheer.rowAria} data-region="cheers-row">
	{#each row as c (c.kind === 'emoji' ? c.emoji : c.kind)}
		{@const Icon = c.kind === 'emoji' ? null : ICON[c.kind]}
		{@const combo = comboOn(stream, cheerKey(c))}
		<button
			type="button"
			class="c"
			disabled={offline}
			aria-label={combo
				? t.cheer.comboAria(t.cheer.forAria(cheerLabel(c), name), combo)
				: t.cheer.forAria(cheerLabel(c), name)}
			data-cheer={c.kind === 'emoji' ? c.emoji : c.kind}
			data-sent={pressed && sameCheer(pressed, c) ? '' : undefined}
			data-pulse={pulse !== null && c.kind === pulse ? '' : undefined}
			data-combo={combo ? (combo >= 25 ? 'max' : combo >= 10 ? 'hot' : '') : undefined}
			onanimationend={(e) => {
				if (e.animationName.endsWith('halo')) pressed = null;
			}}
			{@attach holdToCheer(
				() => cheerKey(c),
				() => send(c)
			)}
		>
			{#key combo >= 10 ? combo : 0}<span class="ic" data-wiggle={combo >= 10 || undefined}
					>{#if c.kind === 'emoji'}<span class="glyph" aria-hidden="true">{c.emoji}</span>{:else if Icon}<Icon
							aria-hidden="true"
						/>{/if}</span
				>{/key}
			<span class="l">{c.kind === 'emoji' ? '' : cheerLabel(c)}</span>
			{#if combo}<ComboBadge n={combo} />{/if}
		</button>
	{/each}
	<button
		type="button"
		class="c more"
		disabled={offline}
		data-pulse={pulseMore ? '' : undefined}
		aria-label={t.cheer.moreCheers}
		onclick={onmore}
	>
		<More aria-hidden="true" />
	</button>
</div>

<style>
	/* The prototype's `.cheers`: four tiles, then ⋯ at tap width. */
	.cheers {
		display: grid;
		grid-template-columns: repeat(4, 1fr) var(--enc-size-tap);
		gap: var(--enc-space-xs);
	}
	.c {
		position: relative;
		appearance: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-3xs);
		min-width: 0;
		min-height: var(--enc-size-action);
		padding: var(--enc-space-2xs) var(--enc-space-3xs);
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		line-height: var(--enc-font-line-height-snug);
		white-space: nowrap;
		cursor: pointer;
		transition: transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
		/* A press held streams cheers: no text selection or callout under the thumb. */
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		touch-action: manipulation;
	}
	.ic {
		display: inline-flex;
	}
	.c :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-accent-cheer);
	}
	.glyph {
		display: grid;
		place-items: center;
		height: var(--enc-size-icon);
		font-size: var(--enc-font-size-phone-heading);
		line-height: 1;
	}
	.l:empty {
		display: none;
	}
	.c:active:not(:disabled, [aria-disabled='true']) {
		transform: scale(0.96);
	}
	.c:disabled,
	.c[aria-disabled='true'] {
		cursor: default;
		opacity: var(--enc-opacity-disabled);
	}
	/* The halo on the pressed cheer: a pseudo-element's opacity only (DS-24). shortcut: border.halo (GAP-7) has no token
	   yet, so the ring is border.tube wide; swap it in when tokens.json gains it. */
	.c::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-accent-cheer-halo);
		opacity: 0;
		pointer-events: none;
	}
	.c[data-sent]::before,
	.c[data-pulse]::before {
		animation: halo var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes halo {
		50% {
			opacity: 1;
		}
	}
	/* NEW-08's combo (proto `.combo`, no box): the icon tilts and grows; from ×10 it glows, stronger from ×25, and each
	   cheer wiggles it once. */
	.c[data-combo] .ic {
		transform: rotate(-10deg) scale(1.3);
	}
	.c[data-combo='hot'] .ic {
		--enc-glow-color: var(--enc-color-accent-cheer);
		filter: drop-shadow(0 0 var(--enc-glow-blur-tube) var(--enc-glow-color));
	}
	.c[data-combo='max'] .ic {
		--enc-glow-color: var(--enc-color-accent-cheer);
		filter: drop-shadow(0 0 var(--enc-glow-blur-text) var(--enc-glow-color));
	}
	.ic[data-wiggle] {
		animation: wiggle var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes wiggle {
		33% {
			rotate: 4deg;
		}
		66% {
			rotate: -4deg;
		}
	}
	/* Reduced motion: no wiggle or tilt; the badge and glow stay. */
	@media (prefers-reduced-motion: reduce) {
		.c[data-combo] .ic {
			transform: none;
		}
		.ic[data-wiggle] {
			animation: none;
		}
	}
</style>
