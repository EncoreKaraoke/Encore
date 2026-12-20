<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): token gaps, and the optional close is a plain pill button with the
  catalogue label, not the shared Button's outline variant (02 §7 deviations 3 and 5). -->
<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		closeLabel,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
		/** The close button's label, from the caller (#5852); without one there is no close. */
		closeLabel?: string;
	} = $props();
</script>

<div
	bind:this={ref}
	data-slot="dialog-footer"
	class={cn('flex flex-col-reverse gap-sm tablet:flex-row tablet:justify-end', className)}
	{...restProps}
>
	{@render children?.()}
	{#if closeLabel}
		<DialogPrimitive.Close
			class="min-h-tap rounded-pill border-hairline border-border-strong bg-transparent px-base text-phone-label text-text-primary"
		>
			{closeLabel}
		</DialogPrimitive.Close>
	{/if}
</div>
