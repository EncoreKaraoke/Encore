<!-- Three rules an innocent edit would break. EVERY STATE VARIANT IS `data-[state=checked]`, never `data-checked`:
  bits-ui emits `data-state`, so the shorthand matches nothing, Tailwind emits no rule at all, and the switch is silently
  inert in both states. `p-[0]` stays explicit, though Preflight now zeroes it too — the root is a button, and the UA's own
  `padding: 1px 6px` would eat the track's content box and leave the thumb 2px of travel. The tap box is the root's `::after`, never its own box:
  the track draws 32 × 18, and the `::after` reaches md past each end and is tap-min tall, centred (#3724), so it
  stays inside a row whose height is a tap or more. Every size comes from the thumb's one token (icon-xs) and the hairline border, so the
  track, the thumb and its travel move together (#1664). -->
<script lang="ts">
	import { Switch as SwitchPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		checked = $bindable(false),
		...restProps
	}: WithoutChildrenOrChild<SwitchPrimitive.RootProps> = $props();
</script>

<SwitchPrimitive.Root
	bind:ref={ref}
	bind:checked={checked}
	data-slot="switch"
	class={cn(
		'data-[state=checked]:bg-accent-primary data-[state=unchecked]:bg-border-control aria-invalid:border-status-error-fg shrink-0 rounded-full border border-transparent h-[calc(var(--enc-size-icon-xs)+2*var(--enc-border-hairline))] w-[calc(2*var(--enc-size-icon-xs))] peer group/switch relative inline-flex items-center justify-start p-[0] after:absolute after:-inset-x-md after:inset-y-[calc((100%_-_var(--enc-size-tap-min))/2)] data-disabled:cursor-not-allowed data-disabled:opacity-(--enc-opacity-disabled)',
		className
	)}
	{...restProps}
>
	<SwitchPrimitive.Thumb
		data-slot="switch-thumb"
		class={cn(
			'bg-text-primary rounded-full size-[var(--enc-size-icon-xs)] data-[state=checked]:translate-x-[calc(100%-2*var(--enc-border-hairline))] data-[state=unchecked]:translate-x-[0] pointer-events-none block ring-0',
			'rtl:data-[state=checked]:translate-x-[calc(-100%)]'
		)}
	/>
</SwitchPrimitive.Root>

<style>
	/* The thumb is a CHILD component, so it carries no scoping hash for this file and a plain rule would ship and match
	   nothing; data-slot is also more stable across a re-vendor than a class of ours. Motion is opt-in inside a
	   no-preference block rather than declared-then-reset, and the transition is on `transform` alone. */
	@media (prefers-reduced-motion: no-preference) {
		:global([data-slot='switch-thumb']) {
			transition: transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
		}
	}
</style>
