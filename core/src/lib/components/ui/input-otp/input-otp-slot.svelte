<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008, 02 §7 deviations): no shadow, ring or transition; the active cell
  shows the focus colour on its border, since the real input is visually hidden and the cell cannot take the ring;
  separate token-radius cells (the group sets the gap), token surfaces, the tap floor, and text-phone-title outside
  cn() (README §6). The caret is a steady bar: the registry's blink is a motion utility the tree bans. -->
<script lang="ts">
	import { PinInput as InputOTPPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let { ref = $bindable(null), cell, class: className, ...restProps }: InputOTPPrimitive.CellProps = $props();
</script>

<InputOTPPrimitive.Cell
	cell={cell}
	bind:ref={ref}
	data-slot="input-otp-slot"
	class={[
		cn(
			'relative flex size-enc-tap items-center justify-center rounded-enc-sm border-hairline border-border-strong bg-surface-sunken font-enc-semibold text-text-primary outline-none aria-invalid:border-status-error-fg data-[active=true]:border-accent-focus',
			className
		),
		'text-phone-title'
	]}
	{...restProps}
>
	{#snippet child({ props })}
		<div {...props} data-active={cell.isActive}>
			{cell.char}
			{#if cell.hasFakeCaret}
				<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
					<div class="h-icon-xs w-(--enc-border-hairline) bg-text-primary"></div>
				</div>
			{/if}
		</div>
	{/snippet}
</InputOTPPrimitive.Cell>
