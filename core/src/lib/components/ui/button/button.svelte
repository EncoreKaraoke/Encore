<script lang="ts" module>
	/* The Encore button (02 C8). Names carry the `enc-` infix where Tailwind owns the plain one (DS-10). See
	   docs/FRONTEND.md#shared-components. */
	import { type VariantProps, tv } from 'tailwind-variants';
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	export const encButtonVariants = tv({
		// The weight as `font-(--…)`: tailwind-merge reads `font-enc-bold` as a family and drops `font-sign` for it.
		// The icon-to-label gap is `sm`, as the prototype's `.btn`.
		base: 'inline-flex items-center justify-center gap-enc-sm rounded-enc-pill font-sign font-(--enc-font-weight-bold) font-stretch-condensed text-[length:var(--enc-font-size-phone-label)] leading-[1.1] text-center whitespace-normal [overflow-wrap:anywhere] min-h-action px-xl py-enc-xs appearance-none border-0 cursor-pointer select-none no-underline transition-transform duration-tap ease-enc-out [&_svg]:size-icon [&_svg]:shrink-0 aria-disabled:cursor-not-allowed aria-disabled:bg-surface-base aria-disabled:text-text-dim aria-disabled:shadow-none aria-disabled:scale-100 aria-disabled:[border:var(--enc-border-line)_dashed_var(--enc-color-border-strong)] [&:is(a)[aria-disabled=true]]:pointer-events-none',
		variants: {
			variant: {
				primary:
					'bg-accent-primary text-text-on-neon glow-lift [--enc-glow-color:var(--enc-color-accent-primary)] enabled:active:scale-96',
				secondary:
					'bg-surface-raised text-text-primary [border:var(--enc-border-line)_solid_var(--enc-color-border-strong)] enabled:active:scale-96',
				quiet:
					'bg-transparent text-text-primary [border:var(--enc-border-line)_solid_var(--enc-color-border-subtle)] enabled:active:scale-96',
				add: 'bg-accent-add text-text-on-neon glow-lift [--enc-glow-color:var(--enc-color-accent-add)] enabled:active:scale-96',
				ok: 'bg-status-ok-fg text-text-on-neon',
				danger:
					'bg-surface-raised text-text-primary [border:var(--enc-border-line)_solid_var(--enc-color-status-error-fg)] [&_svg]:text-status-error-fg enabled:active:scale-96'
			},
			size: {
				action: 'min-h-action',
				// The length form, because tailwind-merge reads the named type size as a colour and drops the variant's. A
				// type size also drops the base's `leading-[1.1]` in tailwind-merge, so each size that sets one sets it again.
				tall: 'min-h-action-lg text-[length:var(--enc-font-size-phone-title)] leading-[1.1]',
				tap: 'min-h-enc-tap px-enc-md',
				// The prototype's `.btn.mini`: a 44 px row of small controls, such as Singing's End song and Key and guide.
				// `!` for the same reason as `icon` below.
				mini: 'min-h-tap-min! py-0! px-enc-md! text-[length:var(--enc-font-size-phone-small)] leading-[1.1]',
				// `!`: tailwind-merge doesn't know the base's `min-h-action px-xl py-enc-xs`, so it keeps them, and they
				// made an icon button 48 × 56 where the prototype's is a 48 px circle. Its glyph is the prototype's `.ibtn svg`,
				// icon-sm, a step under a labelled button's.
				icon: 'size-enc-tap min-h-enc-tap! p-0! [&_svg]:size-icon-sm'
			},
			block: { true: 'w-full' }
		},
		defaultVariants: { variant: 'primary', size: 'action' }
	});

	export type EncButtonVariant = NonNullable<VariantProps<typeof encButtonVariants>['variant']>;
	export type EncButtonSize = NonNullable<VariantProps<typeof encButtonVariants>['size']>;

	/* C-BTN-02 (a disabled button carries its reason) is the lint rule's to enforce: config/eslint-surfaces.mjs. */
	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: EncButtonVariant;
			size?: EncButtonSize;
			block?: boolean;
			/** Shows `loadingLabel` ("Adding…") in the label's place; the button keeps its width. */
			loading?: boolean;
			loadingLabel?: string;
			/** Shows ✓ `doneLabel` ("Added") in the label's place, for motion.done. */
			done?: boolean;
			doneLabel?: string;
			/** Why it is disabled, rendered beside it and linked by aria-describedby. */
			disabledReason?: string;
		};
</script>

<script lang="ts">
	import Check from '$lib/components/enc/icons/Check.svelte';

	let {
		class: className,
		variant,
		size,
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		block,
		loading,
		loadingLabel,
		done,
		doneLabel,
		disabledReason,
		children,
		...restProps
	}: ButtonProps = $props();

	const reasonId = $props.id();
	// On the element too, so a container can style one variant in its context (a sheet's quiet footer button). Not
	// `data-variant`: shadcn parts and galleries already use that name for their own.
	const encVariant = $derived(variant ?? 'primary');
	const encClass = $derived(encButtonVariants({ variant: encVariant, size: size ?? 'action', block }));
	const describedBy = $derived(
		[restProps['aria-describedby'], disabled && disabledReason ? reasonId : null].filter(Boolean).join(' ') || undefined
	);
	const swapped = $derived(Boolean((loading && loadingLabel) || (done && doneLabel)));
</script>

{#snippet encLabel()}
	<!-- One grid cell for the label and its stand-in, so the button keeps the label's width while it swaps. The icon gap
	  is the button's own (`inherit` down both spans), so a screen that sets the button's gap sets the label's. -->
	<span class="grid place-items-center [gap:inherit]">
		<span class="inline-flex items-center [gap:inherit] [grid-area:1/1]" class:invisible={swapped}>
			{@render children?.()}
		</span>
		{#if loading && loadingLabel}
			<span class="[grid-area:1/1]">{loadingLabel}</span>
		{:else if done && doneLabel}
			<span class="inline-flex items-center [gap:inherit] [grid-area:1/1]"><Check />{doneLabel}</span>
		{/if}
	</span>
{/snippet}

{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		data-enc-variant={encVariant}
		class={cn(encClass, className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
		aria-describedby={describedBy}
	>
		{@render encLabel()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		data-enc-variant={encVariant}
		class={cn(encClass, className)}
		type={type}
		disabled={disabled}
		aria-disabled={disabled || undefined}
		aria-busy={loading || undefined}
		{...restProps}
		aria-describedby={describedBy}
	>
		{@render encLabel()}
	</button>
{/if}
{#if disabled && disabledReason}
	<span id={reasonId} class="text-phone-small text-text-secondary">{disabledReason}</span>
{/if}
