<!-- Encore's range geometry over the Bits UI primitive. Three styling mechanisms, each forced rather than chosen: the
  ROOT is reached by data-slot in a global rule (it is a child component, so a scoped class compiles to a hash that lands
  on no element and the whole rule dies silently), the TRACK is ordinary scoped CSS because this file renders that span,
  and the FILL and THUMB are utilities because a class is the only thing that reaches a child component. Every caller
  arrives through `$lib/ui/FieldSlider.svelte` — the one wrapper that names the thumbs. Orientation reads bits-ui's
  data-orientation: the registry's data-horizontal is never set, so the fill had no height and never drew. -->
<script lang="ts">
	import { Slider as SliderPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		value = $bindable(),
		orientation = 'horizontal',
		class: className,
		...restProps
	}: WithoutChildrenOrChild<SliderPrimitive.RootProps> = $props();

	/* NO LAYOUT SHIFT ON LOAD (#1404). Bits' default `contain` keeps the thumb inside the rail by MEASURING the thumb and
	   rail, which the server cannot, so its render used a 0-100 scale and the thumb jumped up to half its width on mount.
	   `exact` never measures; the CSS below draws the same contained geometry from `--p`, the value's fraction. That CSS
	   assumes a horizontal left-to-right slider, as every caller is today. */
	const min = $derived(restProps.min ?? 0);
	const max = $derived(restProps.max ?? 100);
	// Clamped, so an out-of-range stored value cannot put the thumb past the rail (#1405).
	const p = $derived(
		typeof value === 'number' && max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
	);
</script>

<!-- Discriminated unions + destructuring (required for bindable) do not get along, so we shut TypeScript up by casting
  `value` to `never`. -->
<SliderPrimitive.Root
	bind:ref={ref}
	bind:value={value as never}
	data-slot="slider"
	orientation={orientation}
	thumbPositioning="exact"
	style="--p: {p}"
	class={cn(
		'data-disabled:cursor-not-allowed data-[orientation=vertical]:min-h-tile relative flex w-full touch-none items-center select-none data-disabled:opacity-(--enc-opacity-disabled) data-[orientation=vertical]:h-full data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col',
		className
	)}
	{...restProps}
>
	{#snippet children({ thumbItems })}
		<span
			data-slot="slider-track"
			data-orientation={orientation}
			class="encore-slider-track rounded-full data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full relative grow overflow-hidden"
		>
			<SliderPrimitive.Range
				data-slot="slider-range"
				class="absolute select-none data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full bg-accent-primary"
			/>
		</span>
		{#each thumbItems as thumb (thumb.index)}
			<SliderPrimitive.Thumb
				data-slot="slider-thumb"
				index={thumb.index}
				class="rounded-full block shrink-0 select-none disabled:pointer-events-none disabled:opacity-(--enc-opacity-disabled) size-[var(--enc-size-tap-min)]"
			/>
		{/each}
	{/snippet}
</SliderPrimitive.Root>

<style>
	/* `:global`, keyed on shadcn's own data-slot, because the root is a Bits UI component: a scoped class here compiles to
	   a hash that matches no element, so the rule and the 44px tap floor with it die in the build while
	   `touch-targets.test.ts` still reads the rule and passes. `ui-scoped-style-reach.test.ts` checks reach. */
	:global([data-slot='slider']) {
		min-height: var(--enc-size-tap-min);
		width: 100%;
		cursor: pointer;
		/* Half the visible dot's width: the 44 px thumb box is centred on it. */
		--thumb-r: calc(var(--enc-size-avatar) / 2);
	}
	/* The thumb is a 44 px target (A-08, A-09); its visible dot stays the avatar size. */
	:global([data-slot='slider-thumb']::before) {
		content: '';
		position: absolute;
		inset: calc(50% - var(--thumb-r));
		box-sizing: border-box;
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-tube-pressed) solid var(--enc-color-text-primary);
		background: var(--enc-color-accent-primary);
	}
	/* `contain`'s geometry, drawn from `--p`: contain puts the thumb's centre, and the range's end, at r + p(W - 2r), r the
	   thumb's half-width. The thumb's `left` is that one length, as contain's was, so it lands on the same sub-pixel;
	   the range's end is pulled back by (1 - 2p)r, within 0.1px of contain's and always under the thumb. Server and
	   client render the same box. !important because Bits writes both as inline style. */
	:global([data-slot='slider-thumb']) {
		left: calc(var(--p) * (100% - 2 * var(--thumb-r)) + var(--thumb-r)) !important;
	}
	:global([data-slot='slider-range']) {
		right: calc((1 - var(--p)) * 100% - (1 - 2 * var(--p)) * var(--thumb-r)) !important;
	}
	/* The rail is this control's boundary, so it takes a hairline ring in border-control, as the fields do, over the
	   sunken fill. */
	.encore-slider-track {
		height: var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-hairline) solid var(--enc-color-border-control);
		background: var(--enc-color-surface-sunken);
	}
</style>
