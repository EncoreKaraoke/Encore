<script lang="ts">
	// C-SLOT-01 (02 C7): any of the 10 colours may be picked, taken or not (R9); a taken one names who has it.
	import type { Slot } from '$lib/contract';
	import { t } from '$lib/copy';
	import Check from '../icons/Check.svelte';
	import { SLOTS, initialOf, slotColour } from './singer';

	interface SlotPickerProps {
		value: Slot;
		taken: Partial<Record<Slot, string>>;
		initial: string;
		onchange: (s: Slot) => void;
		/** G-30: every slot has one label under it, its colour's name or "{Name} too"; G-01 the colour's name, then who
		 *  has it on a line of its own. */
		named?: boolean;
	}

	let { value = $bindable(), taken, initial, onchange, named = false }: SlotPickerProps = $props();

	const letter = $derived(initialOf(initial));
	const pick = (s: Slot) => {
		value = s;
		onchange(s);
	};
</script>

<div class="slots" role="group" aria-label={t.join.colour.group}>
	{#each SLOTS as s (s)}
		{@const who = taken[s]}
		<div class="slot" class:named={named}>
			<button
				type="button"
				class="swatch"
				style="--c: {slotColour(s)}"
				aria-pressed={value === s}
				aria-label={t.join.colour.slotLabel(t.join.colour.names[s - 1]!, who)}
				onclick={() => pick(s)}
			>
				<span aria-hidden="true">{letter}</span>
				{#if value === s}<span class="tick" aria-hidden="true"><Check /></span>{/if}
			</button>
			{#if named}
				<span class="who" class:on={value === s} aria-hidden="true"
					>{who ? t.you.name.slotTaken(who) : t.join.colour.names[s - 1]}</span
				>
			{:else}
				<!-- G-01 §3: the colour's name under the swatch, "Alex too" under that (R5-03, as G-30's). -->
				<span class="who line" class:on={value === s} aria-hidden="true">{t.join.colour.names[s - 1]}</span>
				{#if who}<span class="who line holder" aria-hidden="true">{t.you.name.slotTaken(who)}</span>{/if}
			{/if}
		</div>
	{/each}
</div>

<style>
	.slots {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(calc(var(--enc-size-avatar-lg) + var(--enc-space-md)), 1fr));
		gap: var(--enc-space-sm) var(--enc-space-2xs);
	}
	/* A grid, as the prototype's slot button: its rows share the spare height of a taller neighbour's row. */
	.slot {
		display: grid;
		justify-items: center;
		/* The prototype's slot button: `3xs` above, below and between the swatch and its lines. */
		gap: var(--enc-space-3xs);
		padding-block: var(--enc-space-3xs);
		min-width: 0;
	}
	/* G-30, the prototype's `.slots button` and `.nm`: a hairline above, between and below; a long name wraps, never
	   clips (R4A-19). */
	.slot.named {
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-3xs) 0;
	}
	.named .who {
		text-align: center;
		white-space: normal;
		overflow-wrap: anywhere;
		line-height: 1.25;
	}
	.swatch {
		appearance: none;
		position: relative;
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		display: grid;
		place-items: center;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: var(--c);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-black);
		cursor: pointer;
		outline: var(--enc-border-tube) solid transparent;
		outline-offset: var(--enc-border-focus-offset);
		transition:
			transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out),
			outline-color var(--enc-motion-duration-tap) var(--enc-motion-easing-out),
			box-shadow var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.swatch:active {
		transform: scale(0.94);
	}
	.swatch[aria-pressed='true'] {
		outline-color: var(--c);
		--enc-glow-color: var(--c);
		box-shadow: var(--enc-glow-md);
	}
	.swatch:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
	}
	.tick {
		position: absolute;
		right: calc(var(--enc-space-2xs) * -1);
		bottom: calc(var(--enc-space-2xs) * -1);
		display: grid;
		place-items: center;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		background: var(--enc-color-text-primary);
		color: var(--enc-color-text-on-paper);
	}
	.tick :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.who {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
	}
	.who.on {
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-semibold);
	}
	/* The prototype's `.nm` and `.hasit`: the colour's name wraps, never clips, at 1.25. */
	.line {
		text-align: center;
		white-space: normal;
		overflow-wrap: anywhere;
		line-height: 1.25;
	}
</style>
