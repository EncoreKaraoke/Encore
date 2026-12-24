<!-- Now's cheers row (ENC-NGNOW-006, NEW-01): your last 4 different cheers, seeded with the built-ins, then ⋯ for the
  Cheers picker. One tap sends; the pressed one shows a halo; "Sent" is the toast. Keeps the cheer cooldown (02 C10). -->
<script lang="ts">
	import type { Component } from 'svelte';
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
	import { cheerLabel, cheerRow, sameCheer } from './cheer-row';
	import { useCheerCooldown } from './useCheerCooldown.svelte';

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
		onsend: (c: SentCheer) => void;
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
	const cooldown = useCheerCooldown();
	let pressed = $state<SentCheer | null>(null);

	function send(c: SentCheer) {
		if (!cooldown.tap()) return;
		pressed = c;
		onsend(c);
	}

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
		<button
			type="button"
			class="c"
			disabled={offline}
			aria-disabled={cooldown.resting || undefined}
			aria-label={cooldown.resting ? t.cheer.nice : t.cheer.forAria(cheerLabel(c), name)}
			data-cheer={c.kind === 'emoji' ? c.emoji : c.kind}
			data-sent={pressed && sameCheer(pressed, c) ? '' : undefined}
			data-pulse={pulse !== null && c.kind === pulse ? '' : undefined}
			onanimationend={() => (pressed = null)}
			onclick={() => send(c)}
		>
			{#if c.kind === 'emoji'}<span class="glyph" aria-hidden="true">{c.emoji}</span>{:else if Icon}<Icon
					aria-hidden="true"
				/>{/if}
			<span class="l">{c.kind === 'emoji' ? '' : cheerLabel(c)}</span>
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
</style>
