<!-- C11 CheerLayer (DL-BLD-51, T-04 §3): the cheer lane right of the lyrics, always present so the layout never jumps.
  Empty, it is one faint static cheer icon at its foot. A cheer rises up it as one chip, reaction icon and first name,
  over 1.44 s (`cheer` × 1.6): one in flight at base, the ones that came meanwhile waiting in the 8-slot buffer and
  riding on the next chip as "+N" (TVS-24). Late at night, no chips. The box's extras (D-48), each loaded only while it
  is on: `hype-meter` adds the lane's meter and flare (`tv/extras/hype-meter/`); `dense-cheers` replaces the one chip
  in flight with the fountain, up to 6 chips in 2 groups (`tv/extras/dense-cheers/`), except under reduced motion. -->
<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import type { Phase, ReactionBurst } from '$lib/party/tv-view';
	import { motion } from '$lib/design/motion';
	import { durations } from '$lib/design/tokens';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import { loadExtra } from '../extras-load';
	import { flourish } from '../frame';
	import { tvHints } from '../debug';
	import CheerChip from './CheerChip.svelte';
	import { createCheerQueue, type CheerChip as Chip } from './cheerQueue';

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
		/** D-48 `dense-cheers` is on for this screen. */
		dense?: boolean;
	}

	let {
		recent = [],
		names = {},
		phase = 'peak',
		on = true,
		turnId = null,
		hype = false,
		dense = false
	}: CheerLayerProps = $props();

	// The extras' render paths, imported only while each is on (TV-65); off, or while one loads, the lane alone.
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
	type FountainProps = {
		recent: readonly ReactionBurst[];
		names: Readonly<Record<string, { firstName: string }>>;
		phase: Phase;
		turnId: string | null;
	};
	// Reduced motion keeps the base lane: the fountain is all movement.
	let Fountain = $state.raw<Component<FountainProps> | null>(null);
	$effect(() => {
		if (!dense || !on || motion.reduced) return void (Fountain = null);
		let gone = false;
		void loadExtra<Component<FountainProps>>('dense-cheers').then((c) => {
			if (!gone) Fountain = c;
		});
		return () => (gone = true);
	});

	const FLIGHT_MS = durations.cheer * 1.6;

	// What the screen painted with is history: a reload floats none of it.
	const queue = createCheerQueue(untrack(() => recent));
	let chip = $state<Chip | null>(null);

	// TVS-28b: the chip in flight is the screen's one flourish layer; it waits while Get ready's brighten holds it, and
	// gives way at once if the brighten takes it mid-flight; the cheers that came during its flight then fly once the
	// slot is free, since no delta may come to start them (#4318). With the fountain up, the fountain flies the cheers.
	let retry: ReturnType<typeof setTimeout> | undefined;
	const giveWay = () => {
		chip = null;
		next();
	};
	function next(): void {
		// `dbg.reactionsCap=0` (the Android shell's debug build, #2204): none in flight; any other cap is ≥ the one here.
		if (Fountain || chip || retry || !on || phase === 'late' || !queue.size || tvHints().reactionsCap === 0) return;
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
		// Late at night, or with cheers off on the TV, nothing waits to fly; with the fountain up, it holds them.
		const late = phase === 'late' || !on || !!Fountain;
		untrack(() => {
			queue.offer(bursts);
			if (late) queue.clear();
			next();
		});
	});

	/** The one flight: transform and opacity only, finite, gone when it ends (TV-73). Under reduced motion (the
	 *  system's or this device's own, `data-motion`) the chip appears and goes with no motion at all, a static update
	 *  held for the flight's time (T-04 §8, #5006). */
	function fly(node: HTMLElement) {
		if (motion.reduced) {
			const held = setTimeout(landed, FLIGHT_MS);
			return () => clearTimeout(held);
		}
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
	{#if Fountain && on}
		<Fountain recent={recent} names={names} phase={phase} turnId={turnId} />
	{:else if chip && on}
		{#key chip.key}
			<CheerChip
				class="flight"
				kind={chip.kind}
				emoji={chip.emoji}
				name={names[chip.singerId]?.firstName ?? ''}
				more={chip.more}
				{@attach fly}
			/>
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
		/* A fixed 40 % (T-04 §3), not the late glow strength that D-44's Dim at late night moves: faint, static, never
		   a layer. */
		opacity: var(--enc-opacity-dim);
	}
	.foot :global(svg) {
		inline-size: var(--enc-size-icon);
		block-size: var(--enc-size-icon);
	}
	/* The one chip in flight rises from just above the foot. */
	.lane :global(.chip.flight) {
		position: absolute;
		inset-inline-start: 0;
		inset-block-end: var(--enc-space-2xl);
		opacity: 0;
	}
</style>
