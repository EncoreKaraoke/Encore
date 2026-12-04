<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): token gaps, and the optional close is a plain pill button with the
  catalogue label, not the shared Button's outline variant (02 §7 deviations 3 and 5). -->
<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { t } from '$lib/copy';
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		showCloseButton = false,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
		showCloseButton?: boolean;
	} = $props();
</script>

<div
	bind:this={ref}
	data-slot="dialog-footer"
	class={cn('flex flex-col-reverse gap-enc-sm sm:flex-row sm:justify-end', className)}
	{...restProps}
>
	{@render children?.()}
	{#if showCloseButton}
		<DialogPrimitive.Close
			class="min-h-enc-tap rounded-enc-pill border-hairline border-border-strong bg-transparent px-enc-base text-phone-label text-text-primary"
		>
			{t.state.close}
		</DialogPrimitive.Close>
	{/if}
</div>
