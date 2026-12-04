<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): token gap. -->
<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div bind:this={ref} data-slot="dialog-header" class={cn('flex flex-col gap-enc-xs', className)} {...restProps}>
	{@render children?.()}
</div>
