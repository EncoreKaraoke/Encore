<!-- shadcn-svelte@1.6.1, vendored as toggle-group's registry dependency and patched with it (ENC-DS-008, 02 §7
  deviations): no transition, shadow or focus-visible ring (the [data-ui='enc'] ring is the one ring), pill radius,
  token surfaces, the tap floor, and text-phone-label outside cn()/tv() because twMerge reads it as a colour (README
  §6). Not used by the old UI. -->
<script lang="ts" module>
	import { type VariantProps, tv } from 'tailwind-variants';

	export const toggleVariants = tv({
		base: "group/toggle inline-flex min-h-enc-tap min-w-enc-tap items-center justify-center gap-enc-xs rounded-enc-pill px-enc-base font-enc-semibold whitespace-nowrap disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-status-error-fg aria-pressed:bg-surface-pressed data-[state=on]:bg-surface-pressed [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-icon-sm",
		variants: {
			variant: {
				// border-0: Preflight is off, so a <button> keeps the UA's outset border unless the variant clears it.
				default: 'border-0 bg-transparent',
				outline: 'border-hairline border-border-strong bg-transparent'
			},
			size: {
				default: '',
				sm: 'px-enc-sm',
				lg: 'px-enc-lg'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	});

	export type ToggleVariant = VariantProps<typeof toggleVariants>['variant'];
	export type ToggleSize = VariantProps<typeof toggleVariants>['size'];
	export type ToggleVariants = VariantProps<typeof toggleVariants>;
</script>

<script lang="ts">
	import { Toggle as TogglePrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		pressed = $bindable(false),
		class: className,
		size = 'default',
		variant = 'default',
		...restProps
	}: TogglePrimitive.RootProps & {
		variant?: ToggleVariant;
		size?: ToggleSize;
	} = $props();
</script>

<TogglePrimitive.Root
	bind:ref={ref}
	bind:pressed={pressed}
	data-slot="toggle"
	class={[cn(toggleVariants({ variant, size }), className), 'text-phone-label']}
	{...restProps}
/>
