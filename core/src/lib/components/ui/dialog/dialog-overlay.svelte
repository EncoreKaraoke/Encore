<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): the scrim token replaces bg-black/10, the backdrop blur is removed, and
  tw-animate's fade becomes an opacity transition at motion.ms('ui') (02 §7 deviations 1-2, #2272). -->
<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { motion } from '$lib/design/motion';
	import { cn } from '$lib/utils.js';

	let { ref = $bindable(null), class: className, style, ...restProps }: DialogPrimitive.OverlayProps = $props();
</script>

<DialogPrimitive.Overlay
	bind:ref={ref}
	data-slot="dialog-overlay"
	class={cn(
		'fixed inset-0 isolate z-50 bg-surface-scrim transition-opacity ease-enc-out data-starting-style:opacity-0 data-ending-style:opacity-0',
		className
	)}
	{...restProps}
	style={[style, `transition-duration: ${motion.ms('ui')}ms`].filter(Boolean).join('; ')}
/>
