<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): the scrim token replaces bg-black/10, and the fade and backdrop blur are
  removed (02 §7 deviations 1-2). -->
<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let { ref = $bindable(null), class: className, ...restProps }: DialogPrimitive.OverlayProps = $props();
</script>

<DialogPrimitive.Overlay
	bind:ref={ref}
	data-slot="dialog-overlay"
	class={cn('fixed inset-0 isolate z-50 bg-surface-scrim', className)}
	{...restProps}
/>
