<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008): the registry's unstyled `cn-input-otp` hook class is dropped. -->
<script lang="ts">
	import { PinInput as InputOTPPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		inputRef = $bindable(null),
		class: className,
		value = $bindable(''),
		...restProps
	}: InputOTPPrimitive.RootProps = $props();
</script>

<InputOTPPrimitive.Root
	bind:ref={ref}
	bind:inputRef={inputRef}
	bind:value={value}
	data-slot="input-otp"
	spellcheck={false}
	class={cn(
		'flex items-center has-disabled:opacity-(--enc-opacity-disabled)',
		'disabled:cursor-not-allowed',
		className
	)}
	{...restProps}
/>
