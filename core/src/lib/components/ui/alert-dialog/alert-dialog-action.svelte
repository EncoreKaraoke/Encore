<script lang="ts">
	import { AlertDialog as AlertDialogPrimitive } from 'bits-ui';
	import { encButtonVariants, type EncButtonVariant, type EncButtonSize } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		variant = 'primary',
		size = 'action',
		...restProps
	}: AlertDialogPrimitive.ActionProps & {
		variant?: EncButtonVariant;
		size?: EncButtonSize;
	} = $props();
</script>

<AlertDialogPrimitive.Action
	bind:ref={ref}
	data-slot="alert-dialog-action"
	class={cn(encButtonVariants({ variant, size }), className)}
	{...restProps}
/>
