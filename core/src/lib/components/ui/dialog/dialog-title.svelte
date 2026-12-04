<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): text-phone-title, outside cn() so twMerge keeps it (README §6). -->
<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let { ref = $bindable(null), class: className, ...restProps }: DialogPrimitive.TitleProps = $props();
</script>

<DialogPrimitive.Title
	bind:ref={ref}
	data-slot="dialog-title"
	class={[cn('leading-enc-snug font-enc-semibold', className), 'text-phone-title']}
	{...restProps}
/>
