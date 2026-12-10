<!-- SHARED Rotator (TV-16, TVS-26): one of `count` children at a time, advanced only by the shared rotation clock's
  slot (`a` the ideas, `b` the ticker), so two never change in the same tick. The incoming child fades in by opacity
  over `sheet` (420 ms), a compositor animation, never a Svelte transition (TVS-25a); reduced motion swaps. New content
  shows at the next tick: the index is clamped, never reset, when `count` changes. `onturn` is told of each advance, so
  a column fitted by height refits to the new child (#4689). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { tvClock, type RotatorSlot } from '../rotation-clock';

	let {
		count,
		slot,
		child,
		onturn
	}: { count: number; slot: RotatorSlot; child: Snippet<[number]>; onturn?: () => void } = $props();

	let i = $state(0);
	const shown = $derived(count ? i % count : 0);
	$effect(() => {
		if (count < 2) return;
		return tvClock.onRotate(slot, () => {
			i = (i + 1) % count;
			onturn?.();
		});
	});
</script>

{#if count}
	<div class="rotator" data-rotator={slot}>
		{#key shown}
			<div class="child">{@render child(shown)}</div>
		{/key}
	</div>
{/if}

<style>
	.rotator {
		display: grid;
	}
	/* A grid item's floor is its content's width, so a one-line title would widen the column past its edge; 0 lets
	   the child's own ellipsis or clamp take it (#3855). */
	.child {
		min-width: 0;
		animation: in var(--enc-motion-duration-sheet) var(--enc-motion-easing-out);
	}
	@keyframes in {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.child {
			animation: none;
		}
	}
</style>
