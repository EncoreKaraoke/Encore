<!-- C13's segmented end: one bar under the label, its whole width; pressed is late-night pink with a tick. -->
<script lang="ts">
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import Check from '../icons/Check.svelte';
	import type { SegmentedControl } from './settings-row';

	interface Props {
		control: SegmentedControl;
		/** The value shown, which may be a save's ahead of the room's. */
		value: string;
		/** The id of the row's label, which names the bar. */
		labelledby: string;
		disabled: boolean;
		onpick: (next: string) => void;
	}
	let { control: c, value: v, labelledby, disabled, onpick }: Props = $props();
</script>

<span class="end">
	<ToggleGroup.Root
		type="single"
		class="seg"
		disabled={disabled}
		bind:value={
			() => v,
			(next: string) => {
				if (next && next !== v) onpick(next);
			}
		}
		aria-labelledby={labelledby}
	>
		{#each c.options as o (o.value)}
			<ToggleGroup.Item value={o.value}>
				{#if o.value === v}<Check aria-hidden="true" />{/if}{o.label}
			</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>
</span>

<style>
	/* A row's end (SettingsRow's `.end`), here on a line of its own under the label (its `.stack .end`). */
	.end {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: 1 1 100%;
		max-width: 100%;
		margin-left: 0;
		color: var(--enc-color-text-secondary);
	}
	.end :global(.seg) {
		display: flex;
		flex-wrap: wrap;
		width: 100%;
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-3xs);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-base);
	}
	.end :global(.seg [data-slot='toggle-group-item']) {
		/* Each option takes its label's width plus a share of the rest, as the prototype's do; one never shrinks below
		   its label (a long one wraps the bar) or below a tap (C-02-AT-02). A label wider than the whole bar wraps
		   between its words inside the bar, not off the screen. */
		flex: 1 0 auto;
		min-width: var(--enc-size-tap);
		max-width: 100%;
		white-space: normal;
		overflow-wrap: break-word;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-2xs);
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
		font-stretch: condensed;
		gap: var(--enc-space-3xs);
	}
	.end :global(.seg [data-slot='toggle-group-item'][data-state='on']) {
		--enc-glow-color: var(--enc-color-accent-late);
		background: var(--enc-color-accent-late);
		color: var(--enc-color-text-on-neon);
		box-shadow: var(--enc-glow-press);
	}
	/* Disabled (locked, offline), the pressed one is dashed as the toggle and stepper are, not faded: pink at half
	   opacity under dark text fell under 3 : 1 (C-24-AT-02). The outline keeps its size. */
	.end :global(.seg [data-slot='toggle-group-item'][data-state='on']:disabled) {
		opacity: 1;
		background: transparent;
		box-shadow: none;
		color: var(--enc-color-text-secondary);
		outline: var(--enc-border-line) dashed var(--enc-color-border-strong);
		outline-offset: calc(-1 * var(--enc-border-line));
	}
	.end :global(.seg [data-slot='toggle-group-item']:focus-visible) {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
		outline-offset: var(--enc-border-focus-offset);
	}
	.end :global(.seg svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
