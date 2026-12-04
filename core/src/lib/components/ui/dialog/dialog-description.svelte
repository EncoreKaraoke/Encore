<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): token ink and text-phone-body, outside cn() so twMerge keeps it
  (README §6); the link hover colour is dropped. -->
<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let { ref = $bindable(null), class: className, ...restProps }: DialogPrimitive.DescriptionProps = $props();
</script>

<DialogPrimitive.Description
	bind:ref={ref}
	data-slot="dialog-description"
	class={[
		cn('leading-body text-text-secondary *:[a]:underline *:[a]:underline-offset-3', className),
		'text-phone-body'
	]}
	{...restProps}
/>
