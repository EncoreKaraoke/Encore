<!-- TvReacts in the header's middle column (NEW-08, tier 1): the newest cheer's icon and first name rise in, hold lit
  2 s, then settle to "<newest> +N" (AT-TV-13). One sender's combo is one entry that grows, "Jo x12", lit from x10
  (AT-TV-14). From tier 2 (#6056) the slot stacks the room's top 3 kinds instead, "+N" at tier 2 and no number from
  tier 3. Transform and opacity only, one finite animation per new cheer or combo step. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { CheerSender, ReactionBurst } from '$lib/party/tv-view';
	import { motion } from '$lib/design/motion';
	import { durations, easings } from '$lib/design/tokens';
	import { t } from '$lib/copy/en-tv';
	import { ICON } from './icons';
	import { createSlot, type Slot } from './slot';
	import type { TierView } from './tiers';

	let {
		recent,
		senders = [],
		names = {},
		turnId = null,
		tier = null,
		emoji
	}: {
		/** The TV's `cheers.recent`: the newest bursts, oldest first. */
		recent: readonly ReactionBurst[];
		/** The TV's `cheers.senders`: each person's cheers for the song, for the combos (AT-TV-14). */
		senders?: readonly CheerSender[];
		/** First names by singer id, as the TV snapshot's `people`. */
		names?: Readonly<Record<string, { firstName: string }>>;
		/** The song on now: a new one empties the slot. */
		turnId?: string | null;
		/** Tiers 2-4 (#6056): from tier 2 the slot stacks up to 3 kinds, "+N" at tier 2 and no number from tier 3. */
		tier?: TierView | null;
		/** The newest emoji sent: the stack's face for an emoji kind. */
		emoji?: string;
	} = $props();

	const stack = $derived(tier && tier.tier >= 2 && tier.stack.length ? tier.stack : null);
	/** tv cheers.md §4: the rise, 250 ms, from .45rem below. */
	const RISE_MS = 250;
	const STEP_MS = 180;

	// What the screen painted with is history: a reload shows none of it.
	const model = createSlot(
		untrack(() => recent),
		untrack(() => senders)
	);
	let slot = $state<Slot | null>(null);

	$effect(() => {
		void turnId;
		untrack(() => {
			model.clear();
			slot = null;
		});
	});
	$effect(() => {
		slot = model.offer(recent, senders, performance.now());
	});
	// One timer for the slot's next change of its own (settle, then empty); none while it is empty.
	$effect(() => {
		if (!slot) return;
		const wait = model.nextIn(performance.now());
		if (wait === null) return;
		const id = setTimeout(() => (slot = model.at(performance.now())), wait);
		return () => clearTimeout(id);
	});

	const Icon = $derived(slot && slot.kind !== 'emoji' ? ICON[slot.kind] : null);
	const name = $derived(slot ? (names[slot.singerId]?.firstName ?? '') : '');

	/** A new cheer rises in; under reduced motion it simply appears. */
	function rise(node: HTMLElement) {
		if (motion.reduced) return;
		const a = node.animate(
			[
				{ transform: 'translateY(.45rem)', opacity: 0 },
				{ transform: 'none', opacity: 1 }
			],
			{ duration: RISE_MS, easing: easings.out }
		);
		return { destroy: () => a.cancel() };
	}

	/** A combo's count steps 1.15 to 1 on each change (cheers.md, combo: 180 ms); under reduced motion it just reads. */
	function step(node: HTMLElement) {
		if (motion.reduced) return;
		const a = node.animate([{ transform: 'scale(1.15)' }, { transform: 'none' }], {
			duration: STEP_MS,
			easing: easings.out
		});
		return { destroy: () => a.cancel() };
	}
</script>

<span class="reacts" aria-label={t.tv.header.cheers} data-tv-reacts>
	{#if stack && tier}
		<!-- Tiers 2-4: the room's kinds, stacked; the name gives way to the crowd. -->
		<span class="cheer flurry" data-tv-flurry={tier.tier} use:rise>
			{#each stack as k (k)}
				{@const KIcon = k === 'emoji' ? null : ICON[k]}
				<span class="i sk k-{k}" aria-hidden="true" data-sk={k}
					>{#if KIcon}<KIcon />{:else}<span class="emoji">{emoji ?? ''}</span>{/if}</span
				>
			{/each}
			{#if tier.tier === 2 && tier.more}<span class="more">{t.tv.cheer.more(tier.more)}</span>{/if}
		</span>
	{:else if slot && (Icon || slot.emoji)}
		{#key slot.key}
			<span class="cheer" data-lit={slot.lit ? '' : undefined} use:rise style:--settle="{durations.ui}ms">
				{#if Icon}<span class="i k-{slot.kind}" aria-hidden="true"><Icon /></span>
				{:else}<span class="i emoji" aria-hidden="true" data-emoji={slot.emoji}>{slot.emoji}</span>{/if}
				<bdi class="nm">{name}</bdi>
				{#if slot.combo}
					{#key slot.combo}<span class="combo" data-combo={slot.combo} use:step>{t.tv.cheer.combo(slot.combo)}</span
						>{/key}
				{:else if slot.more}<span class="more">{t.tv.cheer.more(slot.more)}</span>{/if}
			</span>
		{/key}
	{/if}
</span>

<style>
	/* The header's fixed column: a long name or a growing count stays inside it (AT-TV-14, the box never moves). */
	.reacts {
		display: flex;
		align-items: center;
		block-size: 100%;
		min-inline-size: 0;
		overflow: hidden;
	}
	.cheer {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-inline-size: 0;
		max-inline-size: 100%;
		font: var(--enc-font-weight-bold) var(--enc-font-size-tv960-secondary) / 1 var(--enc-font-family-sign);
		color: var(--enc-color-text-primary);
		white-space: nowrap;
	}
	.i {
		display: inline-flex;
		inline-size: 1.5rem;
		block-size: 1.5rem;
		transition: transform var(--settle) var(--enc-motion-easing-out);
	}
	/* Tiers 2-4: the kinds overlap a little, newest-most on top; the stack never grows past 3. */
	.sk + .sk {
		margin-inline-start: -0.8rem;
	}
	.flurry .more {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-primary);
	}
	.i :global(svg) {
		inline-size: 100%;
		block-size: 100%;
	}
	/* The glyph is sized from the icon's box, not the line, so a ZWJ sequence or a flag stays inside it (an emoji
	   font's line box is about 1.2em); it brings its own colours. */
	.emoji {
		align-items: center;
		justify-content: center;
		font-size: calc(1.5rem * 0.8);
		line-height: 1;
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
	/* Again! is lime (cheers.md §3, color.hue.lime). Raw primitives are barred and no semantic lime token exists,
	   so this reads the lime slot alias. shortcut: swap in a semantic token when the design copy adds one. */
	.k-again {
		color: var(--enc-color-singer-5);
	}
	.k-emoji {
		color: var(--enc-color-accent-cheer);
	}
	/* Held lit: the icon a touch bigger; settling drops it. No glow: the TV bars filters and blur (04 §9, TV-13). */
	[data-lit] .i {
		transform: scale(1.15);
	}
	.i,
	.more,
	.combo {
		flex: none;
	}
	.nm {
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.more {
		font: var(--enc-font-weight-regular) var(--enc-font-size-tv960-secondary) / 1 var(--enc-font-family-body);
		color: var(--enc-color-text-secondary);
	}
	/* Tabular figures, so x9 to x10 grows by one digit and nothing jitters. */
	.combo {
		display: inline-block;
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	[data-lit] .combo {
		color: var(--enc-color-text-primary);
	}
	@media (prefers-reduced-motion: reduce) {
		.i {
			transition: none;
		}
	}
</style>
