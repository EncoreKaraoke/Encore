<!-- C11 CheerLayer (DL-BLD-51, T-04 §3): the cheer lane right of the lyrics, always present so the layout never jumps.
  Empty, it is one faint static cheer icon at its foot. A cheer rises up it as one chip, reaction icon and first name,
  over 1.44 s (`cheer` × 1.6): one in flight at base, the ones that came meanwhile waiting in the 8-slot buffer and
  riding on the next chip as "+N" (TVS-24). Late at night, no chips. With the box's `hype-meter` extra on (D-48) the
  lane also carries its meter and flare (`tv/extras/hype-meter/`, loaded only then). shortcut: `dense-cheers` (the
  fountain) is not built yet; it lands under `tv/extras/dense-cheers/` (`tv/extras-load.ts`). -->
<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import type { Phase, ReactionBurst } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import { durations } from '$lib/design/tokens';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { loadExtra } from '../extras-load';
	import { flourish } from '../frame';
	import { createCheerQueue, type CheerChip } from './cheerQueue';

	interface CheerLayerProps {
		/** The song's newest bursts (D-06's `recent`, oldest first). */
		recent?: readonly ReactionBurst[];
		/** First names by singer id, as the TV snapshot's `people`. */
		names?: Readonly<Record<string, { firstName: string }>>;
		phase?: Phase;
		/** D-44's `tvOnScreen.cheers`: off, the lane keeps its box (the lyrics never move) and draws nothing. */
		on?: boolean;
		/** The turn on stage: a new song drops the cheers still waiting from the last one. */
		turnId?: string | null;
		/** D-48 `hype-meter` is on for this screen (`extraOn(tv.extras, 'hype-meter')`). */
		hype?: boolean;
	}

	let { recent = [], names = {}, phase = 'peak', on = true, turnId = null, hype = false }: CheerLayerProps = $props();

	// The extra's render path, imported only while it is on (TV-65); off, or while it loads, the lane alone.
	type Meter = Component<{ recent: readonly ReactionBurst[] }>;
	let HypeMeter = $state.raw<Meter | null>(null);
	$effect(() => {
		if (!hype || !on) return void (HypeMeter = null);
		let gone = false;
		void loadExtra<Meter>('hype-meter').then((c) => {
			if (!gone) HypeMeter = c;
		});
		return () => (gone = true);
	});

	const ICON: Record<ReactionBurst['kind'], Component> = {
		clap: Clap,
		love: Heart,
		fire: Flame,
		star: Star,
		again: Restart
	};
	const FLIGHT_MS = durations.cheer * 1.6;

	// What the screen painted with is history: a reload floats none of it.
	const queue = createCheerQueue(untrack(() => recent));
	let chip = $state<CheerChip | null>(null);

	// TVS-28b: the chip in flight is the screen's one flourish layer; it waits while Get ready's brighten holds it, and
	// gives way at once if the brighten takes it mid-flight.
	let retry: ReturnType<typeof setTimeout> | undefined;
	const giveWay = () => (chip = null);
	function next(): void {
		if (chip || retry || !on || phase === 'late' || !queue.size) return;
		const wait = flourish.waitMs();
		if (wait > 0) {
			retry = setTimeout(() => ((retry = undefined), next()), wait);
			return;
		}
		if (!flourish.ask(FLIGHT_MS, giveWay)) return;
		chip = queue.next();
	}
	function landed(): void {
		flourish.release(giveWay);
		chip = null;
		next();
	}
	$effect(() => () => {
		clearTimeout(retry);
		flourish.release(giveWay);
	});
	// A new song: whatever waited from the last one is gone (`clear()`'s own rule); a chip in flight lands as usual.
	// Untested: between songs the scene leaves T-04 (T-02, T-03), which unmounts the lane and its queue anyway; this
	// covers a stage kept mounted across turns.
	let turnSeen = untrack(() => turnId);
	$effect(() => {
		const id = turnId;
		if (id === turnSeen) return;
		turnSeen = id;
		untrack(() => queue.clear());
	});
	$effect(() => {
		const bursts = recent;
		// Late at night, or with cheers off on the TV, nothing waits to fly.
		const late = phase === 'late' || !on;
		untrack(() => {
			queue.offer(bursts);
			if (late) queue.clear();
			next();
		});
	});

	/** The one flight: transform and opacity only, finite, gone when it ends (TV-73). */
	function fly(node: HTMLElement) {
		const a = node.animate(
			[
				{ transform: 'translateY(0)', opacity: 0 },
				{ transform: 'translateY(-2rem)', opacity: 1, offset: 0.15 },
				{ transform: 'translateY(-16rem)', opacity: 0 }
			],
			{ duration: FLIGHT_MS, easing: 'ease-out' }
		);
		a.onfinish = landed;
		return () => a.cancel();
	}
</script>

<aside class="lane" aria-hidden="true" data-damage-exempt="cheer-lane" data-off={on ? undefined : ''}>
	<!-- The foot first: painted before the chip, so a chip in flight promotes nothing after it. -->
	{#if on}<span class="foot"><Clap /></span>{/if}
	{#if HypeMeter}<HypeMeter recent={recent} />{/if}
	{#if chip && on}
		{@const Icon = ICON[chip.kind]}
		{#key chip.key}
			<span class="chip" data-cheer={chip.kind} {@attach fly}>
				<span class="icon"><Icon /></span>
				<bdi class="name">{names[chip.singerId]?.firstName ?? ''}</bdi>
				{#if chip.more}<span class="more">{t.tv.cheer.more(chip.more)}</span>{/if}
			</span>
		{/key}
	{/if}
</aside>

<style>
	.lane {
		position: relative;
		inline-size: 100%;
		block-size: 100%;
		contain: strict;
	}
	.foot {
		position: absolute;
		inset-inline: 0;
		inset-block-end: 0;
		display: grid;
		place-items: center;
		color: var(--enc-color-accent-cheer);
		/* The dim strength (T-04 §3, the late phase's 40 %): faint, static, never a layer. */
		opacity: 0.4;
	}
	.foot :global(svg),
	.icon :global(svg) {
		inline-size: var(--enc-size-icon);
		block-size: var(--enc-size-icon);
	}
	/* TvChip size="sm"'s plate: reaction icon + first name, rising from just above the foot. */
	.chip {
		position: absolute;
		inset-inline-start: 0;
		inset-block-end: var(--enc-space-2xl);
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		max-inline-size: 100%;
		padding: var(--enc-space-3xs) var(--enc-space-md) var(--enc-space-3xs) var(--enc-space-xs);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-semibold);
		line-height: 1.2;
		white-space: nowrap;
		opacity: 0;
	}
	.icon {
		flex: none;
		display: inline-grid;
		color: var(--enc-color-accent-cheer);
	}
	/* A capped name ellipsizes inside the 150 lane; the "+N" never does (T-04 §3). */
	.name {
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.more {
		flex: none;
	}
</style>
