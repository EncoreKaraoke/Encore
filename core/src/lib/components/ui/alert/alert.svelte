<!-- The Encore alert plates (02 C12): error, warn and ok, and a neutral plate with no variant. -->
<script lang="ts" module>
	export type AlertVariant = 'error' | 'warn' | 'ok';
</script>

<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		variant,
		role = 'alert',
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
		variant?: AlertVariant;
		/* Overridable, unlike the registry's hardcoded `alert`: `phone-inventory.test.ts` requires every live region to be POLITE. */
		role?: 'alert' | 'status' | null;
	} = $props();
</script>

<div
	bind:this={ref}
	data-slot="alert"
	data-variant={variant}
	role={role ?? undefined}
	class={cn('enc-alert', className)}
	{...restProps}
>
	{@render children?.()}
</div>

<style>
	/* 02 C12 plates: radius.row, padding space.md, gap space.sm, icon AND word (DS-06). */
	.enc-alert {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		column-gap: var(--enc-space-sm);
		row-gap: var(--enc-space-3xs);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		/* The prototype's plates (`.okplate`, `.warnplate`, `.errplate`) set no size: the body's. */
		font-size: var(--enc-font-size-phone-body);
		text-align: left;
	}
	.enc-alert > :global(svg) {
		grid-row: span 2;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.enc-alert > :global(:not(svg)) {
		grid-column: 2;
		overflow-wrap: anywhere;
	}
	.enc-alert :global([data-slot='alert-title']) {
		font-weight: var(--enc-font-weight-bold);
	}
	/* The registry's description balances its lines, which leaves a short plate half empty on a phone. */
	.enc-alert :global([data-slot='alert-description']) {
		font-size: inherit;
		color: inherit;
		text-wrap: pretty;
	}
	.enc-alert[data-variant='error'] {
		background: var(--enc-color-status-error-plate);
		border-color: var(--enc-color-status-error-fg);
		color: var(--enc-color-status-error-text);
	}
	.enc-alert[data-variant='error'] :global([data-slot='alert-title']) {
		color: var(--enc-color-status-error-text);
	}
	/* app.css `.errplate svg`: the status red, set down to the title's first line. */
	.enc-alert[data-variant='error'] > :global(svg) {
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-error-fg);
	}
	.enc-alert[data-variant='warn'] {
		background: var(--enc-color-status-warn-plate);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
	}
	.enc-alert[data-variant='warn'] > :global(svg) {
		color: var(--enc-color-status-warn-fg);
	}
	.enc-alert[data-variant='ok'] {
		background: var(--enc-color-status-ok-plate);
		border-color: var(--enc-color-status-ok-fg);
	}
	.enc-alert[data-variant='ok'] > :global(svg) {
		color: var(--enc-color-status-ok-fg);
	}
</style>
