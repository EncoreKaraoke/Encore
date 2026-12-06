<script lang="ts">
	import { AlertDialog as AlertDialogPrimitive } from 'bits-ui';
	import { encButtonVariants, type EncButtonVariant, type EncButtonSize } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		variant = 'quiet',
		size = 'action',
		...restProps
	}: AlertDialogPrimitive.CancelProps & {
		variant?: EncButtonVariant;
		size?: EncButtonSize;
	} = $props();
</script>

<AlertDialogPrimitive.Cancel
	bind:ref={ref}
	data-slot="alert-dialog-cancel"
	class={cn(encButtonVariants({ variant, size }), className)}
	{...restProps}
/>
