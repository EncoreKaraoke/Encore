<!-- shadcn-svelte@1.6.1, patched (ENC-DS-008, 02 §7 deviations): pill radius, no outline shadow, and the gap reads the
  space ladder (spacing names an enc-space rung, default none) instead of the registry's numeric --spacing() multiple. Orientation reads bits-ui's data-orientation: the registry's
  data-vertical is never set. -->
<script lang="ts" module>
	import { getContext, setContext } from 'svelte';
	import { toggleVariants } from '$lib/components/ui/toggle/index.js';
	import type { VariantProps } from 'tailwind-variants';

	type ToggleVariants = VariantProps<typeof toggleVariants>;
	export type ToggleGroupSpacing = 'none' | '3xs' | '2xs' | 'xs' | 'sm' | 'md' | 'base';

	interface ToggleGroupContext extends ToggleVariants {
		spacing?: ToggleGroupSpacing;
		orientation?: 'horizontal' | 'vertical';
	}

	export function setToggleGroupCtx(props: ToggleGroupContext) {
		setContext('toggleGroup', props);
	}

	export function getToggleGroupCtx() {
		return getContext<Required<ToggleGroupContext>>('toggleGroup');
	}
</script>

<script lang="ts">
	import { ToggleGroup as ToggleGroupPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		size = 'default',
		spacing = 'none',
		orientation = 'horizontal',
		variant = 'default',
		...restProps
	}: ToggleGroupPrimitive.RootProps &
		ToggleVariants & {
			spacing?: ToggleGroupSpacing;
			orientation?: 'horizontal' | 'vertical';
		} = $props();

	setToggleGroupCtx({
		get variant() {
			return variant;
		},
		get size() {
			return size;
		},
		get spacing() {
			return spacing;
		},
		get orientation() {
			return orientation;
		}
	});
</script>

<!--
Discriminated Unions + Destructing (required for bindable) do not
get along, so we shut typescript up by casting `value` to `never`.
-->
<ToggleGroupPrimitive.Root
	bind:value={value as never}
	bind:ref={ref}
	orientation={orientation}
	data-slot="toggle-group"
	data-variant={variant}
	data-size={size}
	data-spacing={spacing}
	style={spacing === 'none' ? undefined : `--gap: var(--enc-space-${spacing})`}
	class={cn(
		'group/toggle-group flex w-fit flex-row items-center gap-(--gap) rounded-enc-pill data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch',
		className
	)}
	{...restProps}
/>
