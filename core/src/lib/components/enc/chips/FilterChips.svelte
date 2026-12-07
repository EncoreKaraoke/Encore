<!-- C15 FilterChips (02 C15): one pressed option of a few, on the shadcn toggle-group (type single). Tab reaches the
  group, arrows move, Space or Enter picks. Pressing the pressed chip again keeps it: a filter always has a value. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import Check from '$lib/components/enc/icons/Check.svelte';

	interface Props {
		/** The pressed option. */
		value: string;
		/** `icon`: drawn on the chip whether pressed or not, in place of the pressed check (A-11's view chips). */
		options: { value: string; label: string; count?: number; icon?: Component<{ 'aria-hidden'?: 'true' }> }[];
		/** The group's accessible name, e.g. "Show". */
		label: string;
		onchange: (value: string) => void;
	}
	let { value, options, label, onchange }: Props = $props();
</script>

<div class="chips">
	<ToggleGroup.Root
		type="single"
		variant="outline"
		spacing="2xs"
		bind:value={
			() => value,
			(v: string) => {
				if (v && v !== value) onchange(v);
			}
		}
		aria-label={label}
	>
		{#each options as o (o.value)}
			<ToggleGroup.Item value={o.value}>
				{#if o.icon}<o.icon aria-hidden="true" />{:else if o.value === value}<Check
						aria-hidden="true"
					/>{/if}{o.label}{#if o.count !== undefined}{' '}<span class="num">{o.count}</span>{/if}
			</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>
</div>

<style>
	.chips :global([data-slot='toggle-group']) {
		flex-wrap: wrap;
	}
	.chips :global([data-slot='toggle-group-item']) {
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		gap: var(--enc-space-2xs);
	}
	.chips :global([data-slot='toggle-group-item'][data-state='on']) {
		background: var(--enc-color-accent-add);
		border-color: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
	}
	/* The toggle's `outline-none` would otherwise beat the shared enc ring. */
	.chips :global([data-slot='toggle-group-item']:focus-visible) {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
		outline-offset: var(--enc-border-focus-offset);
	}
	/* The prototype's `.num`: a count after the label, the chip's gap apart, in tabular figures. */
	.num {
		font-variant-numeric: tabular-nums;
	}
	.chips :global([data-slot='toggle-group-item'] svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
