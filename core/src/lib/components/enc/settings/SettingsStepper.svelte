<!-- C13's stepper, inside its row's end group: − value +, a gap skipped, an end's reason kept focusable (C-BTN-02). -->
<script lang="ts">
	import { kitWords } from '../kit-words';
	import Minus from '../icons/Minus.svelte';
	import Plus from '../icons/Plus.svelte';
	import type { StepperControl } from './settings-row';

	interface Props {
		control: StepperControl;
		/** The value shown, which may be a save's ahead of the room's. */
		value: number;
		/** The row's id: the end reasons' ids hang off it. */
		id: string;
		label: string;
		disabled: boolean;
		onstep: (n: number) => void;
	}
	let { control: c, value: v, id, label, disabled, onstep }: Props = $props();
	const words = kitWords().settingsRow;

	const step = $derived(c.step ?? 1);
	const inGap = (n: number) => !!c.gap && n > c.gap[0] && n < c.gap[1];
	// ENC-NGSET-002: past the ceiling is "No limit", and down from it is the ceiling again.
	const free = $derived(!!c.unlimited && v === c.unlimited.value);
	const stepDown = $derived(inGap(v - step) ? c.gap![0] : v - step);
	const down = $derived(free ? c.max : stepDown);
	const stepUp = $derived(inGap(v + step) ? c.gap![1] : v + step);
	const up = $derived(c.unlimited && stepUp > c.max && !free ? c.unlimited.value : stepUp);
	const atMin = $derived(!free && down < c.min);
	const atMax = $derived(free || (up > c.max && up !== c.unlimited?.value));
	const minWhy = $derived(atMin && !disabled ? c.minReason : undefined);
	const maxWhy = $derived(atMax && !disabled ? c.maxReason : undefined);
</script>

<button
	type="button"
	class="b"
	aria-label={c.decLabel ?? words.less(label)}
	disabled={disabled || (atMin && !minWhy)}
	aria-disabled={minWhy ? 'true' : undefined}
	aria-describedby={minWhy ? `${id}-min` : undefined}
	onclick={() => !atMin && onstep(down)}><Minus aria-hidden="true" /></button
>
{#if minWhy}<span id="{id}-min" class="vh">{minWhy}</span>{/if}
<span class="out">
	<output aria-live="polite" class:free={free}>{free ? c.unlimited!.label : c.format ? c.format(v) : v}</output>
	{#if c.sub}<small>{c.sub}</small>{/if}
</span>
<button
	type="button"
	class="b"
	aria-label={c.incLabel ?? words.more(label)}
	disabled={disabled || (atMax && !maxWhy)}
	aria-disabled={maxWhy ? 'true' : undefined}
	aria-describedby={maxWhy ? `${id}-max` : undefined}
	onclick={() => !atMax && onstep(up)}><Plus aria-hidden="true" /></button
>
{#if maxWhy}<span id="{id}-max" class="vh">{maxWhy}</span>{/if}

<style>
	/* Stepper: − value +, spaced as any end (the prototype's `.setr .end` gap outranks its `.mstep` one). */
	/* `flex: none`: a narrow row (320) squeezes the value's line, never the 44 px tap (#5127). */
	button.b {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		padding: 0;
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	button.b :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	button.b:disabled,
	button.b[aria-disabled='true'] {
		border-style: dashed;
		background: transparent;
		color: var(--enc-color-text-dim);
		cursor: not-allowed;
	}
	.out {
		display: grid;
		justify-items: center;
		min-width: var(--enc-size-tap);
		text-align: center;
	}
	.out small {
		font-size: var(--enc-font-size-phone-min);
	}
	output {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		font-stretch: condensed;
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-primary);
	}
	/* "No limit" is words, not a count: the row's small value size. */
	output.free {
		font-size: var(--enc-font-size-phone-small);
		white-space: nowrap;
	}
</style>
