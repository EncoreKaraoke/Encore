<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008, 02 §7 deviations): no shadow, pill ends on a joined (spacing none)
  group, token pressed surface, and text-phone-label outside cn() because twMerge reads it as a colour (README §6). -->
<script lang="ts">
	import { ToggleGroup as ToggleGroupPrimitive } from 'bits-ui';
	import { type ToggleVariants, toggleVariants } from '$lib/components/ui/toggle/index.js';
	import { cn } from '$lib/utils.js';
	import { getToggleGroupCtx } from './toggle-group.svelte';

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		size,
		variant,
		...restProps
	}: ToggleGroupPrimitive.ItemProps & ToggleVariants = $props();

	const ctx = getToggleGroupCtx();
</script>

<ToggleGroupPrimitive.Item
	bind:ref={ref}
	data-slot="toggle-group-item"
	data-variant={ctx.variant || variant}
	data-size={ctx.size || size}
	data-spacing={ctx.spacing}
	class={[
		cn(
			toggleVariants({
				variant: ctx.variant || variant,
				size: ctx.size || size
			}),
			'shrink-0 focus-visible:z-10 group-data-[spacing=none]/toggle-group:rounded-none group-data-[orientation=horizontal]/toggle-group:data-[spacing=none]:first:rounded-l-enc-pill group-data-[orientation=horizontal]/toggle-group:data-[spacing=none]:last:rounded-r-enc-pill group-data-[orientation=vertical]/toggle-group:data-[spacing=none]:first:rounded-t-enc-pill group-data-[orientation=vertical]/toggle-group:data-[spacing=none]:last:rounded-b-enc-pill group-data-[orientation=horizontal]/toggle-group:data-[spacing=none]:not-first:border-l-0 group-data-[orientation=vertical]/toggle-group:data-[spacing=none]:not-first:border-t-0',
			className
		),
		'text-phone-label'
	]}
	value={value}
	{...restProps}
/>
