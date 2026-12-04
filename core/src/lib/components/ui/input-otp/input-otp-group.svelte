<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008, 02 §7 deviations): no invalid ring (the cells carry the error border),
  and a token gap between separate cells. -->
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

<div
	bind:this={ref}
	data-slot="input-otp-group"
	aria-hidden="true"
	class={cn('flex items-center gap-enc-xs', className)}
	{...restProps}
>
	{@render children?.()}
</div>
