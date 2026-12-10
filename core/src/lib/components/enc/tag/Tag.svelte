<!-- C15 Tag (02 C15): a short status pill, icon + at most 18 characters. Shared by the song card (C2), shelves and
  admin's StatusChip; callers pass catalogue copy. The label is its own `.t` span, so a caller can cap it (Shelf's
  "Picked by {name}", #3722). -->
<script lang="ts" module>
	export const TAG_VARIANTS = ['neutral', 'warn', 'no', 'ok', 'info', 'host'] as const;
	export type TagVariant = (typeof TAG_VARIANTS)[number];
</script>

<script lang="ts">
	import type { Component } from 'svelte';

	interface Props {
		label: string;
		variant?: TagVariant;
		icon?: Component<{ 'aria-hidden'?: boolean | 'true' | 'false' }>;
		/** Read in place of `label` when the short word needs its long form ("2 min to get ready", R5-13). */
		spoken?: string;
		/** A shorter label a caller can show in `label`'s place where it won't fit (`.t-short`; SongCard's narrow row).
		 *  `label` is still what's read. */
		short?: string;
	}
	let { label, variant = 'neutral', icon: Icon, spoken, short }: Props = $props();
</script>

<span class="tag" data-variant={variant}>
	{#if Icon}<Icon aria-hidden="true" />{/if}{#if spoken || short}<span class="t" aria-hidden="true">{label}</span
		>{#if short}<span class="t-short" aria-hidden="true">{short}</span>{/if}<span class="vh">{spoken ?? label}</span
		>{:else}<span class="t">{label}</span>{/if}
</span>

<style>
	.tag {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-3xs) var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-semibold);
		white-space: nowrap;
	}
	.t-short {
		display: none;
	}
	.tag :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		flex: none;
	}
	.tag[data-variant='warn'] {
		background: var(--enc-color-status-warn-plate);
		color: var(--enc-color-status-warn-fg);
	}
	.tag[data-variant='no'] {
		background: var(--enc-color-status-error-plate);
		color: var(--enc-color-status-error-text);
	}
	.tag[data-variant='ok'] {
		background: var(--enc-color-status-ok-plate);
		color: var(--enc-color-status-ok-fg);
	}
	.tag[data-variant='info'] {
		background: var(--enc-color-status-info-plate);
		color: var(--enc-color-status-info-fg);
	}
	/* The shelf-caption style: "Picked by Alex" with the host mark (app.css hosttag). */
	.tag[data-variant='host'] {
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		border: var(--enc-border-hairline) solid var(--enc-color-accent-cheer);
	}
	.tag[data-variant='host'] :global(svg) {
		color: var(--enc-color-accent-cheer);
	}
</style>
