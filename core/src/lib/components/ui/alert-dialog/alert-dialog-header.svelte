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
	data-slot="alert-dialog-header"
	class={cn(
		'grid grid-rows-[auto_1fr] place-items-center gap-2xs text-center has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-xl tablet:group-data-[size=default]/alert-dialog-content:place-items-start tablet:group-data-[size=default]/alert-dialog-content:text-left tablet:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</div>
