<!-- The registry's appearance is REPLACED by Encore's `.encore-field` look, in scoped CSS rather than utilities. Two
  hard floors, shared with native-select.svelte: a tap-high min-height from the size tokens, and a 16px-or-more
  font-size on every variant, because iOS Safari auto-zooms on focusing any control under 16px and never zooms back.
  Neither variant draws a ring of its own: base.css's global ring draws it. See docs/FRONTEND.md#shared-components. -->
<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLInputAttributes, HTMLInputTypeAttribute } from 'svelte/elements';

	type InputType = Exclude<HTMLInputTypeAttribute, 'file'>;

	type Props = WithElementRef<
		Omit<HTMLInputAttributes, 'type'> & ({ type: 'file'; files?: FileList } | { type?: InputType; files?: undefined })
	>;

	let {
		ref = $bindable(null),
		value = $bindable(),
		type,
		variant = 'field',
		files = $bindable(),
		class: className,
		'data-slot': dataSlot = 'input',
		...restProps
	}: Props & { variant?: 'field' | 'enc' } = $props();
</script>

{#if type === 'file'}
	<input
		bind:this={ref}
		data-slot={dataSlot}
		data-variant={variant}
		class={cn('encore-field', className)}
		type="file"
		bind:files={files}
		bind:value={value}
		{...restProps}
	/>
{:else}
	<input
		bind:this={ref}
		data-slot={dataSlot}
		data-variant={variant}
		class={cn('encore-field', className)}
		type={type}
		bind:value={value}
		{...restProps}
	/>
{/if}

<style>
	/* The default: the admin's compact edit box, rounded, on the raised fill. */
	.encore-field {
		width: 100%;
		box-sizing: border-box;
		padding: var(--enc-space-xs) var(--enc-space-sm);
		border-radius: var(--enc-radius-sm);
		/* border-control, as `enc` below and native-select: the only thing that says "type here", so 3:1 (SC 1.4.11). */
		border: var(--enc-border-hairline) solid var(--enc-color-border-control);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		min-height: var(--enc-size-tap-min);
		font-size: var(--enc-font-size-phone-body);
	}
	/* A rejected value does not self-heal, so the refusal's red, never the reconnecting amber. */
	.encore-field[aria-invalid='true'] {
		border-color: var(--enc-color-status-error-fg);
	}
	/* The redesign's field (02 C5): a token pill, 17px text. */
	.encore-field[data-variant='enc'] {
		min-height: calc(var(--enc-size-tap) + var(--enc-space-2xs));
		padding: 0 var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-control);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-body);
	}
	.encore-field[data-variant='enc']::placeholder {
		color: var(--enc-color-text-secondary);
		opacity: 1;
	}
	.encore-field[data-variant='enc'][aria-invalid='true'] {
		border-color: var(--enc-color-status-error-fg);
	}
	.encore-field:disabled {
		cursor: not-allowed;
		opacity: var(--enc-opacity-disabled);
	}
</style>
