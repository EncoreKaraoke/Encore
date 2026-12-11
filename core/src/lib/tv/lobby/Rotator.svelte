<!-- SHARED Rotator (TV-16, TVS-26): one of `items` at a time, advanced only by the shared rotation clock's slot (T-02's
  one Rotator, its ideas and facts, is `a`, DL-OWN-23), so two never change in the same tick. The incoming child fades in by opacity over
  `sheet` (420 ms), a compositor animation, never a Svelte transition (TVS-25a); reduced motion swaps. New content
  shows at the next tick (T-02 §7, #5271 nit 6): while it rotates, the items it shows are the ones it had at the last
  tick, so a newcomer's fact or new ideas never swap the card on show; the index is clamped, never reset. With fewer
  than two there is no tick, so a change shows at once. `onturn` is told of each advance, so a column fitted by height
  refits to the new child (#4689). -->
<script lang="ts" generics="T">
	import { untrack, type Snippet } from 'svelte';
	import { tvClock, type RotatorSlot } from '../rotation-clock';

	let {
		items,
		slot,
		child,
		onturn
	}: { items: readonly T[]; slot: RotatorSlot; child: Snippet<[T]>; onturn?: () => void } = $props();

	// svelte-ignore state_referenced_locally
	let held = $state.raw(items);
	$effect(() => {
		const now = items;
		if (untrack(() => held).length < 2 || !now.length) held = now;
	});
	let i = $state(0);
	const shown = $derived(held.length ? i % held.length : 0);
	$effect(() => {
		if (held.length < 2) return;
		return tvClock.onRotate(slot, () => {
			held = untrack(() => items);
			i = held.length ? (i + 1) % held.length : 0;
			onturn?.();
		});
	});
</script>

{#if held.length}
	<div class="rotator" data-rotator={slot}>
		{#key shown}
			<div class="child">{@render child(held[shown]!)}</div>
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
