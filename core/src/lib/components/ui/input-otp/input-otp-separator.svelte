<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): the icon size reads the token, and the default mark is the secondary ink. -->
<script lang="ts">
	import MinusIcon from '@lucide/svelte/icons/minus';
	import type { WithElementRef } from '$lib/utils.js';
	import { cn } from '$lib/utils.js';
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
	data-slot="input-otp-separator"
	role="separator"
	class={cn("flex items-center text-text-secondary [&_svg:not([class*='size-'])]:size-icon-xs", className)}
	{...restProps}
>
	{#if children}
		{@render children?.()}
	{:else}
		<MinusIcon aria-hidden="true" />
	{/if}
</div>
