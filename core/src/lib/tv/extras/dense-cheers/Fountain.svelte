<!-- D-48 `dense-cheers` (04 §12.1, DL-BLD-51, ENC-TVX-103): the cheer fountain on T-04's cheer lane, loaded only while
  the box has it on (`extras-load.ts`); CheerLayer mounts it in place of its one chip in flight. Up to 6 chips in
  flight, in at most 2 groups: each group is one element carrying up to 4 chips, rising as one piece (`transform` and
  `opacity`, linear, 1.44 s). A group holds one of the lane's two cheer slots: the screen's flourish slot (which Get
  ready's brighten and the hype-meter's flare may take, ending the group in it) or the lane's own (`laneSlot`). The
  next group leaves once the last has cleared its own height; with no slot left, the rest ride on the last chip as
  "+N" (TVS-24). Late at night, no chips. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { Phase, ReactionBurst } from '$lib/party/tv-view';
	import { durations } from '$lib/design/tokens';
	import { flourish, laneSlot } from '../../frame';
	import CheerChip from '../../stage/CheerChip.svelte';
	import { createCheerQueue, type CheerChip as Chip } from '../../stage/cheerQueue';
	import { clearMs, GATHER_MS, groupKeyframes, groupSize } from './fountain';
	import { tvHints } from '../../debug';

	let {
		recent = [],
		names = {},
		phase = 'peak',
		turnId = null
	}: {
		recent?: readonly ReactionBurst[];
		names?: Readonly<Record<string, { firstName: string }>>;
		phase?: Phase;
		turnId?: string | null;
	} = $props();

	const RISE_MS = durations.cheer * 1.6;
	// What the screen painted with is history: a reload floats none of it.
	const queue = createCheerQueue(untrack(() => recent));

	type Group = { id: number; chips: Chip[]; slot: 'flourish' | 'lane'; end: () => void };
	let groups = $state.raw<Group[]>([]);
	let seq = 0;
	let clearAt = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const inFlight = () => groups.reduce((n, g) => n + g.chips.length, 0);
	function later(ms: number): void {
		if (timer) return;
		timer = setTimeout(() => ((timer = undefined), pump()), ms);
	}
	const release = (g: Group) => (g.slot === 'flourish' ? flourish : laneSlot).release(g.end);

	function pump(): void {
		if (phase === 'late' || !queue.size) return;
		const now = performance.now();
		if (now < clearAt) return later(clearAt - now);
		const n = groupSize(queue.size, inFlight(), tvHints().reactionsCap);
		// Six in flight: the next leaves when a group lands (its finish pumps).
		if (!n) return;
		const g: Group = { id: ++seq, chips: [], slot: 'flourish', end: () => (groups = groups.filter((x) => x !== g)) };
		if (!flourish.ask(RISE_MS, g.end)) {
			if (!laneSlot.ask(RISE_MS, g.end)) return later(Math.max(1, Math.min(flourish.waitMs(), laneSlot.waitMs())));
			g.slot = 'lane';
		}
		// With the other slot busy this is the last group for now: what still waits rides on its last chip.
		const otherBusy = (g.slot === 'flourish' ? laneSlot : flourish).waitMs() > 0;
		g.chips = queue.take(n, otherBusy);
		groups = [...groups, g];
	}

	$effect(() => () => {
		clearTimeout(timer);
		for (const g of untrack(() => groups)) release(g);
	});
	// A new song: whatever waited from the last one is gone; a group in flight lands as usual.
	let turnSeen = untrack(() => turnId);
	$effect(() => {
		const id = turnId;
		if (id === turnSeen) return;
		turnSeen = id;
		untrack(() => queue.clear());
	});
	$effect(() => {
		const bursts = recent;
		const late = phase === 'late';
		untrack(() => {
			queue.offer(bursts);
			if (late) queue.clear();
			// A burst's chips gather a moment, so they leave as one group.
			else later(GATHER_MS);
		});
	});

	/** A group's one flight. Measured once as it mounts (a task, never a frame): how far it rises to the lane's top,
	 *  and when it has cleared its own height for the next. */
	function fly(g: Group) {
		return (node: HTMLElement) => {
			const lane = node.parentElement!;
			const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
			const groupPx = node.offsetHeight;
			const bottom = parseFloat(getComputedStyle(node).bottom) || 0;
			const start = 2.5 * rem;
			const travel = start + lane.clientHeight - bottom - groupPx;
			clearAt = performance.now() + clearMs(groupPx, 1.5 * rem, travel, RISE_MS);
			const a = node.animate(groupKeyframes(travel, start), { duration: RISE_MS, easing: 'linear' });
			a.onfinish = () => {
				release(g);
				groups = groups.filter((x) => x !== g);
				pump();
			};
			return () => a.cancel();
		};
	}
</script>

{#each groups as g (g.id)}
	<span class="group" data-fountain="group" {@attach fly(g)}>
		{#each g.chips as c (c.key)}
			<CheerChip kind={c.kind} emoji={c.emoji} name={names[c.singerId]?.firstName ?? ''} more={c.more} />
		{/each}
	</span>
{/each}

<style>
	/* One group: its chips stacked upward from just above the lane's foot, staggered sideways (the mock's spray). */
	.group {
		position: absolute;
		inset-inline: 0;
		inset-block-end: var(--enc-space-2xl);
		display: flex;
		flex-direction: column-reverse;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		opacity: 0;
	}
	/* A small sideways stagger, each chip capped at the lane less its own offset, so a name keeps its room. */
	.group > :global(.chip) {
		margin-inline-start: var(--off, 0%);
		max-inline-size: calc(100% - var(--off, 0%));
	}
	.group > :global(.chip:nth-child(2)) {
		--off: var(--enc-space-md);
	}
	.group > :global(.chip:nth-child(3)) {
		--off: var(--enc-space-xs);
	}
	.group > :global(.chip:nth-child(4)) {
		--off: var(--enc-space-lg);
	}
</style>
