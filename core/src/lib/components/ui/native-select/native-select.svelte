<!-- The registry's appearance is REPLACED by Encore's `.encore-field` look, in scoped CSS rather than utilities: the
  admin's pill select (A-08, A-09, A-12, A-23). The two hard floors are shared with input.svelte: a tap-high min-height,
  and a 16px font-size, because iOS Safari auto-zooms on focusing any control under 16px and never zooms back. See
  docs/FRONTEND.md#shared-components. -->
<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLSelectAttributes } from 'svelte/elements';

	type NativeSelectProps = Omit<WithElementRef<HTMLSelectAttributes>, 'size'> & {
		size?: 'sm' | 'default';
	};

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		size = 'default',
		children,
		...restProps
	}: NativeSelectProps = $props();
</script>

<div
	class={cn('group/native-select relative w-full has-[select:disabled]:opacity-50', className)}
	data-slot="native-select-wrapper"
	data-size={size}
>
	<select
		bind:value={value}
		bind:this={ref}
		data-slot="native-select"
		data-size={size}
		class="encore-field"
		{...restProps}
	>
		{@render children?.()}
	</select>
	<ChevronDownIcon
		class="top-1/2 right-[var(--enc-space-base)] size-4 -translate-y-1/2 text-[var(--enc-color-text-secondary)] pointer-events-none absolute select-none"
		aria-hidden
		data-slot="native-select-icon"
	/>
</div>

<style>
	/* The admin's `.sel` (admin.css), which every admin screen's select is: a tap-high pill on the raised fill. */
	.encore-field {
		width: 100%;
		box-sizing: border-box;
		appearance: none;
		/* The right padding is composed from the chevron's own inset, size and a gap, so moving the mark moves the padding
			   with it. A literal smaller than that band draws the label THROUGH the glyph. */
		padding: 0 calc(var(--enc-space-base) + 1rem + var(--enc-space-xs)) 0 var(--enc-space-base);
		/* A two-up settings row at 390px gives ~106px of text box, which the longest option exceeds, so the ellipsis is the
			   fallback no padding can replace. */
		text-overflow: ellipsis;
		white-space: nowrap;
		overflow: hidden;
		border-radius: var(--enc-radius-pill);
		/* border-strong, as the admin's inputs (input.svelte's `enc`): a control's boundary takes SC 1.4.11's 3:1 floor. */
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		min-height: var(--enc-size-tap);
		/* 16px or more: iOS Safari zooms on focusing a smaller control. */
		font-size: var(--enc-font-size-phone-body);
	}
	.encore-field:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
	.encore-field:disabled {
		cursor: not-allowed;
	}
</style>
