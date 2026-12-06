<!-- PhasePicker (C-07 §4, 02 §7.0, the PicturePicker pattern): the night's three phases as `aria-pressed` buttons in a
  wrapping grid, each its icon, its name in the sign face and a one-line caption; the pressed one has the add-colour
  border, the pressed surface and a ✓. Like PicturePicker it relies on RoomShell's fieldset for disabling. -->
<script lang="ts">
	import type { Phase } from '$lib/contract';
	import { t } from '$lib/copy';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';

	interface PhasePickerProps {
		/** The heading that names the group. */
		labelledby: string;
		value: Phase;
		onchange: (phase: Phase) => void;
	}

	let { labelledby, value, onchange }: PhasePickerProps = $props();

	const PHASES = [
		{ id: 'warmup', icon: Star },
		{ id: 'peak', icon: Flame },
		{ id: 'late', icon: Moon }
	] as const;
</script>

<div class="phases" role="group" aria-labelledby={labelledby}>
	{#each PHASES as p (p.id)}
		{@const on = p.id === value}
		<button type="button" class="ph {p.id}" aria-pressed={on} data-phase={p.id} onclick={() => onchange(p.id)}>
			<span class="icon" aria-hidden="true"
				>{#if on}<Check />{:else}<p.icon />{/if}</span
			>
			<b>{t.room.areas.phase(p.id)}</b>
			<span class="cap">{t.room.phases.help[p.id]}</span>
		</button>
	{/each}
</div>

<style>
	.phases {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(calc(var(--enc-size-tile-rail) * 0.8), 1fr));
		gap: var(--enc-space-xs);
	}
	.ph {
		appearance: none;
		display: grid;
		align-content: start;
		gap: var(--enc-space-3xs);
		min-height: var(--enc-size-action-lg);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: start;
		cursor: pointer;
		transition: transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.ph:active {
		transform: scale(0.98);
	}
	.ph[aria-pressed='true'] {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-surface-pressed);
	}
	.ph:disabled {
		cursor: default;
		opacity: 0.55;
	}
	/* The icon is the prototype's bare svg grid item: no text line around it. */
	.icon {
		display: flex;
	}
	.icon :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
	}
	.warmup .icon {
		color: var(--enc-color-accent-cheer);
	}
	.peak .icon {
		color: var(--enc-color-accent-primary);
	}
	.late .icon {
		color: var(--enc-color-accent-late);
	}
	.ph[aria-pressed='true'] .icon {
		color: var(--enc-color-accent-add);
	}
	b {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
	}
	.cap {
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
</style>
