<script lang="ts" module>
	export type Reaction = 'clap' | 'love' | 'fire' | 'star' | 'again';
</script>

<script lang="ts">
	// C10 reactions accordion (02 C10, D-06): Clap full width and +4, which opens Love, On fire, Star and Again! as a
	// second row. A tap is one cheer and a press held streams them, with the combo's "×N" (NEW-08).
	import { onDestroy, type Component } from 'svelte';
	import { t } from '$lib/copy';
	import { durations } from '$lib/design/tokens';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Minus from '$lib/components/enc/icons/Minus.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import CheerButton from './CheerButton.svelte';
	import ComboBadge from './ComboBadge.svelte';
	import { comboOn } from './cheer-stream.svelte';
	import { holdToCheer, useCheerStream } from './useCheerStream.svelte';

	interface ReactionsAccordionProps {
		open: boolean;
		roomReaction: Reaction | null;
		disabled: boolean;
		/** Offline (G-27 §5): the buttons stay, disabled; the card says why. */
		off?: boolean;
		/** The singer's first name, for the buttons' names. */
		name: string;
		/** Sends `n` of `r`. */
		onreact: (r: Reaction, n: number) => void;
	}

	let {
		open = $bindable(false),
		roomReaction,
		disabled,
		off = false,
		name,
		onreact
	}: ReactionsAccordionProps = $props();

	const MORE: { id: Exclude<Reaction, 'clap'>; label: string; icon: Component }[] = [
		{ id: 'love', label: t.cheer.love, icon: Heart },
		{ id: 'fire', label: t.cheer.fire, icon: Flame },
		{ id: 'star', label: t.cheer.star, icon: Star },
		{ id: 'again', label: t.cheer.again, icon: Restart }
	];
	const labelOf = (r: Reaction) => (r === 'clap' ? t.cheer.clap : MORE.find((m) => m.id === r)!.label);

	const stream = useCheerStream();
	let sent = $state<Reaction | null>(null);
	let said = $state('');
	let pulse = $state<Reaction | null>(null);
	let lastPulse: Reaction | null = null;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- timer handles, never rendered
	const timers = new Set<ReturnType<typeof setTimeout>>();
	const after = (ms: number, fn: () => void) => {
		const id = setTimeout(() => {
			timers.delete(id);
			fn();
		}, ms);
		timers.add(id);
	};

	const react = (r: Reaction) => (n: number) => {
		onreact(r, n);
		sent = r;
		said = t.cheer.sent(labelOf(r));
		after(durations.ui, () => (sent = null));
	};

	// The room switched to a reaction: its button (or +4 while it is folded away) pulses once, never twice in a row.
	$effect(() => {
		const r = roomReaction;
		if (!r || r === lastPulse) return;
		lastPulse = r;
		pulse = r;
		after(durations.ui, () => (pulse = null));
	});

	onDestroy(() => {
		for (const id of timers) clearTimeout(id);
	});

	const folded = $derived(pulse !== null && pulse !== 'clap' && !open);
</script>

{#if !disabled}
	<div class="rxrow" role="group" aria-label={t.cheer.groupAria(name)} data-region="reactions">
		<CheerButton name={name} sent={sent === 'clap'} pulse={pulse === 'clap'} disabled={off} onsend={react('clap')} />
		<button
			type="button"
			class="rxmore"
			aria-expanded={open}
			aria-label={open ? t.cheer.fewerAria : `${t.cheer.moreGlyph} · ${t.cheer.moreAria}`}
			data-pulse={folded || undefined}
			onclick={() => (open = !open)}
		>
			{#if open}<Minus aria-hidden="true" />{:else}<span class="num" aria-hidden="true">{t.cheer.moreGlyph}</span>{/if}
		</button>
		{#if open}
			<div class="rxmore-row">
				{#each MORE as m (m.id)}
					{@const combo = comboOn(stream, m.id)}
					<button
						type="button"
						class="rx"
						data-rx={m.id}
						data-sent={sent === m.id || undefined}
						data-pulse={pulse === m.id || undefined}
						aria-label={combo
							? t.cheer.comboAria(t.cheer.forAria(m.label, name), combo)
							: t.cheer.forAria(m.label, name)}
						disabled={off}
						{@attach holdToCheer(
							() => m.id,
							() => react(m.id)
						)}
					>
						<m.icon aria-hidden="true" />
						<span>{m.label}</span>
						{#if combo}<ComboBadge n={combo} />{/if}
					</button>
				{/each}
			</div>
		{/if}
		<p class="vh" role="status">{said}</p>
	</div>
{/if}

<style>
	.rxrow {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
		container: rxrow / inline-size;
	}
	.rxmore,
	.rx {
		position: relative;
		appearance: none;
		cursor: pointer;
		font: inherit;
		color: var(--enc-color-text-primary);
		background: var(--enc-color-surface-raised);
	}
	.rxmore {
		flex: none;
		width: var(--enc-size-tap-min);
		min-height: var(--enc-size-tap);
		display: grid;
		place-items: center;
		padding: 0;
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		color: var(--enc-color-text-secondary);
		background: transparent;
	}
	.num {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-small);
	}
	/* The other four: a second row under Clap, 4 across or 2 × 2, never 3 + 1 (G-27); labels are never cut: 2 × 2
	   at the width where four whole labels stop fitting. */
	.rxmore-row {
		flex: 1 1 100%;
		display: grid;
		grid-template-columns: repeat(4, minmax(min-content, 1fr));
		gap: var(--enc-space-2xs);
	}
	@container rxrow (width < 22em) {
		.rxmore-row {
			grid-template-columns: repeat(2, minmax(min-content, 1fr));
		}
	}
	.rx {
		min-width: min-content;
		min-height: var(--enc-size-row);
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 0 var(--enc-space-2xs);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		font-size: var(--enc-font-size-phone-min);
		/* A press held streams cheers: no text selection or callout under the thumb. */
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		touch-action: manipulation;
	}
	.rxmore :global(svg),
	.rx :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.rx span {
		white-space: nowrap;
	}
	.rx:disabled {
		border-style: dashed;
		cursor: default;
	}
	/* Sent and the room pulse animate only a pseudo-element's opacity (DS-24), never box-shadow. */
	.rx::before,
	.rx::after,
	.rxmore::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		opacity: 0;
		pointer-events: none;
	}
	.rx::before {
		background: var(--enc-color-accent-cheer-halo);
	}
	.rx::after,
	.rxmore::after {
		--enc-glow-color: var(--enc-color-accent-cheer);
		box-shadow: var(--enc-glow-sm);
	}
	.rx[data-sent]::before,
	.rx[data-pulse]::after,
	.rxmore[data-pulse]::after {
		animation: rx-flash var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes rx-flash {
		50% {
			opacity: 1;
		}
	}
</style>
