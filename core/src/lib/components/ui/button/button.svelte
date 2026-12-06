<script lang="ts" module>
	/* Vendored from the shadcn-svelte registry, then edited. Each edit is the diff to re-apply after any
	   `add --overwrite`, and each is pinned by a guard so a reverted edit reds rather than shipping: `transition-all` is
	   absent from the base (it animates layout and cannot honour Reduce Motion), `size: icon` is `size-tap` because every
	   registry size is under the 44px floor, the `press` axis, `outline`'s boundary is --control-line rather than the
	   registry's --line-valued `border-border` and dark-scheme `border-input` (SC 1.4.11), no dark-scheme variants at
	   all (#1641: Encore has one theme), and the role-named variants below. See docs/FRONTEND.md#shared-components. */
	import { type VariantProps, tv } from 'tailwind-variants';
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	export const buttonVariants = tv({
		/* `no-underline text-inherit` are on the BASE because a Button may render as an anchor and Preflight is off, so
		   the UA's `a:link` style is never reset — every anchor-shaped button would paint underlined in the browser's link
		   colour. `tailwind-merge` keeps a variant's own colour over these.
		   A DISABLED LINK LOOKS DISABLED: `disabled:` matches only a real <button>, and a link Button is disabled by
		   dropping its href and setting `aria-disabled` (below), so it kept full ink beside a dimmed Try again and ignored
		   the tap. Scoped to `a`, because a <button> may carry `aria-disabled` while staying live (the reorder grip). */
		base: "min-h-tap rounded-md border border-transparent bg-clip-padding text-[length:var(--ph-text-md)] font-medium focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg:not([class*='size-'])]:size-4 group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap outline-none select-none no-underline text-inherit disabled:pointer-events-none disabled:opacity-50 [&:is(a)[aria-disabled=true]]:pointer-events-none [&:is(a)[aria-disabled=true]]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
		variants: {
			variant: {
				/* THE ONE QUEUEING ACTION, on every SongRow. It used to be two variants — this accent fill for "make karaoke",
				   and an `iconReady` green outline for "add a turn" — and the split was wrong on both axes it claimed. The green
				   was --ok, which is simultaneously that row's READINESS signal, so the screen's primary action wore a status
				   colour and read as a badge. The outline also sat on the READY row, where adding a turn IS the point, so the
				   weights were inverted. And because `canProcess` (src/lib/readiness.ts) admits only 'unacquired' and 'failed',
				   the green + also painted on a PROCESSING row, asserting readiness on a song that is by definition not ready.
				   One verb, one fill. The COST difference rides on the MARK (sparkle = strips the vocals first, plus = instant)
				   and on the aria-label, which is where SongRow already says it in words. --ok is now reserved for the ready
				   STATE and appears once per row, in the worded pill. Measured: --accent on the --card row surface is 3.38:1,
				   over SC 1.4.11's 3:1 for a control boundary, and --on-accent on --accent is 5.09:1. */
				iconPrimary:
					'bg-[var(--accent)] text-[var(--on-accent)] disabled:bg-[var(--card2)] disabled:text-[var(--ink-dim)] disabled:opacity-35',
				/* The phone home's identity control (name + colour dot to /you). `min-w-0 shrink` cancels the
				   base's `shrink-0`, which is what the name's ellipsis depends on — a non-shrinking button cannot narrow.
				   `min-h-tap` because it declares no height and would otherwise inherit the 36px default. */
				identity:
					'min-w-0 shrink justify-start gap-[var(--space-sm)] px-[var(--space-xs)] font-normal text-[length:inherit] hover:bg-muted min-h-tap',
				/* The +/- semitone pair. `whitespace-normal` cancels the base's nowrap: "semitone" is one unbreakable token,
				   and at 200% text nowrap forces the row past the 320px reflow floor. DASHED means inert, written as the RESTING
				   state upgraded by `enabled:` rather than a `disabled:` override, so it does not depend on utility order.
				   --control-line and NOT --line on the ENABLED state: this is the one variant with `bg-transparent`, so the
				   border is the entire control — SC 1.4.11's 3:1 applies to it exactly as it does to a text field, and --line
				   was 1.23:1 on the --card (--popover) surface the keycaps sat on when this was measured, inside the now-deleted
				   now-playing sheet. It also fixes an inversion that fell out of the old
				   pair: the live keycap's border (--line, 1.23:1) was DIMMER than its own inert one (--line-strong, 1.57:1),
				   so the enabled control read as the weaker of the two. --control-line is 3.97:1 there. The dashed inert state
				   KEEPS --line-strong: 1.4.11 exempts inactive components by name, and it now sits correctly below the live
				   border rather than above it. */
				keycap:
					'border-dashed border-[var(--line-strong)] bg-transparent text-[var(--ink-dim)] whitespace-normal [overflow-wrap:anywhere] enabled:border-solid enabled:border-[var(--control-line)] enabled:text-[var(--ink)]',
				/* A disclosure trigger in the section-heading register, dim and in sentence case since #1434 (the
				   redesign's no eyebrows; the name stays for its callers) — a LABEL treatment, so no stock variant
				   is close. `whitespace-normal` for the same 200%-text reason as `keycap`. `bg-transparent` for the
				   same reason `ghost` carries it, and it was MISSING until this variant got its first caller
				   (/library's `Sort & filter`): it declares only a hover background, so with Preflight off the UA's
				   mid-grey `buttonface` painted the rest of the time and an eyebrow LABEL rendered as a grey slab
				   that reads as disabled. */
				eyebrow:
					'min-h-tap justify-start gap-[7px] px-[var(--space-3xs)] text-[length:var(--ph-text-xs)] font-bold whitespace-normal bg-transparent text-[var(--ink-dim)] hover:text-[var(--ink)] hover:bg-transparent',
				/* DISABLED IS A SURFACE SWAP, NEVER A SUBTREE OPACITY: compositing a fill and its ink together against the page
				   quietly drops a label under 4.5:1 while every contrast guard keeps passing (SC 1.4.3). So this swaps to the
				   inert pair --card2 under --ink-dim and cancels the base's inherited `disabled:opacity-50`. */
				default:
					'bg-primary text-primary-foreground hover:bg-primary/80 disabled:bg-[var(--card2)] disabled:text-[var(--ink-dim)] disabled:opacity-100',
				/* --control-line replaces the registry's --line-valued border: this variant's only fill, `bg-background`, is
				   1.14:1 on the --card surfaces it ships on, so the border is the whole control, as with `keycap`. See
				   docs/FRONTEND.md's --control-line rule. */
				outline:
					'border-[var(--control-line)] bg-background shadow-xs hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground',
				secondary:
					'bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
				/* `bg-transparent` is a defect fix, not a preference: the registry's ghost paints only on hover, which assumes
				   Preflight zeroed `button { background }`. Preflight is off here, so a ghost BUTTON otherwise shows the UA's
				   mid-grey `buttonface` slab. It belongs on the variant, not a call site. */
				ghost:
					'bg-transparent hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground',
				destructive:
					'bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20',
				link: 'text-primary underline-offset-4 hover:underline'
			},
			size: {
				/* Fills its column — a form's one commit control. A VARIANT rather than a `class="w-full"` at the call site,
				   because app.css scans only this directory for utilities and one written in a page is emitted nowhere.
				   A block cannot grow past its column, so at 200% text on a 320px phone its row has to fold instead:
				   `flex-wrap` drops a trailing Badge or note to its own line rather than centring the excess out of both
				   sides of the box, and `whitespace-normal` (as on `keycap`) lets a label longer than the box wrap.
				   p15 pins both: the On deck `Not yet` row for the wrap, `/settings/server` for the fold. The row gap
				   exists only once a row has wrapped; the inset on all four sides and `text-center` keep a wrapped
				   label off the border, centred. A one-line row is still `min-h-tap`: its content plus the inset is
				   under 44px. */
				block: 'w-full min-h-tap flex-wrap gap-y-[var(--space-3xs)] whitespace-normal p-[var(--space-sm)] text-center',
				/* A content-hugging size that clears the 44px tap floor, which no registry size does (they run 24–40px).
				   Reaching for `sm` silently drops a compliant control to 32px. `min-h-tap` rather than `h-tap`, so the label can
				   grow the box at 200% text instead of overflowing it. */
				/* The inline inset is `lg`, DOWN from the retired `xl` (14) rather than up to `2xl`. Of this size's twelve
				   call sites, three are `{#each}` groups inside /library's `flex-wrap` `.chips` rows, so the rendered
				   count grows with the library and a chip's label can be a whole artist name — 4px per chip is width
				   this app has to defend under SC 1.4.10 at 320px, and narrowing can only ever help there. `blockLg`
				   below keeps `2xl` because it is a full-width SURFACE, not a chip. */
				tap: 'min-h-tap gap-[var(--space-xs)] px-[var(--space-lg)]',
				/* The same shape one step up, for a page whose primary action IS the page's purpose. The
				   radius is --radius, the card/sheet one, because at full width it reads as a surface. */
				blockLg: 'w-full p-[var(--space-2xl)] text-[length:var(--ph-text-lg)] rounded-[var(--radius)]',
				default:
					'h-9 gap-1.5 px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
				xs: "h-6 gap-1 rounded-[min(var(--radius-md),8px)] px-2 text-[length:var(--ph-text-xs)] in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
				sm: 'h-8 gap-1 rounded-[min(var(--radius-md),10px)] px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5',
				lg: 'h-10 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
				icon: 'size-tap grid place-items-center',
				'icon-xs':
					"size-6 rounded-[min(var(--radius-md),8px)] in-data-[slot=button-group]:rounded-md [&_svg:not([class*='size-'])]:size-3",
				'icon-sm': 'size-8 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-md',
				'icon-lg': 'size-10'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	});

	/* THE ENCORE SET (02 C8, DL-BLD-03): a second config BESIDE the one above, which stays byte-identical for the old
	   screens until phase 9. A new screen's root layout calls useEncUi() ($lib/design/ui.ts) and this file renders
	   from encButtonVariants there, so `secondary` and `icon`, the names both sets have, look new only on new screens.
	   Names carry the `enc-` infix where the old bridge or Tailwind owns the plain one (DS-10). */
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
				// made an icon button 48 × 56 where the prototype's is a 48 px circle.
				icon: 'size-enc-tap min-h-enc-tap! p-0!'
			},
			block: { true: 'w-full' }
		},
		defaultVariants: { variant: 'primary', size: 'action' }
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
	export type ButtonSize = VariantProps<typeof buttonVariants>['size'];
	export type EncButtonVariant = NonNullable<VariantProps<typeof encButtonVariants>['variant']>;
	export type EncButtonSize = NonNullable<VariantProps<typeof encButtonVariants>['size']>;
	export type ButtonPress = 'none' | 'ink' | 'accent2' | 'grab';

	/* The union of both sets until phase 9, so no old call site's typecheck changes. C-BTN-02 (a disabled Encore
	   button carries its reason) is the lint rule's to enforce on new screens: config/eslint-surfaces.mjs. */
	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant | EncButtonVariant;
			press?: ButtonPress;
			size?: ButtonSize | EncButtonSize;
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
	import { isEncUi } from '$lib/design/ui';
	import Check from '$lib/components/enc/icons/Check.svelte';

	let {
		class: className,
		variant,
		press = 'none',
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

	const enc = isEncUi();
	const reasonId = $props.id();
	// On the element too, so a container can style one variant in its context (a sheet's quiet footer button). Not
	// `data-variant`: shadcn parts and galleries already use that name for their own.
	const encVariant = $derived((variant ?? 'primary') as EncButtonVariant);
	const encClass = $derived(
		encButtonVariants({
			variant: encVariant,
			size: (size ?? 'action') as EncButtonSize,
			block
		})
	);
	const describedBy = $derived(
		[restProps['aria-describedby'], disabled && disabledReason ? reasonId : null].filter(Boolean).join(' ') || undefined
	);
	const oldClass = $derived(
		buttonVariants({ variant: (variant ?? 'default') as ButtonVariant, size: (size ?? 'default') as ButtonSize })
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

{#if enc}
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
{:else if href}
	<a
		bind:this={ref}
		data-slot="button"
		data-press={press}
		class={cn(oldClass, className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		data-press={press}
		class={cn(oldClass, className)}
		type={type}
		disabled={disabled}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}

<style>
	/* Press feedback as declarations rather than `active:` utilities, because CSS in `src/` is what this repo's source
	   scans can read. `touch-action: none` on the grab case is load-bearing for the reorder drag: without it the browser
	   claims the vertical gesture and `onpointerdown` never fires. `cursor: grab` must stay pinned here and never reach a
	   row (`reorder-mode-source.test.ts`). */
	[data-press='none']:active:not(:disabled) {
		transform: scale(0.96);
	}
	[data-press='ink']:not(:disabled):active {
		transform: scale(0.9);
		color: var(--ink);
	}
	[data-press='accent2']:not(:disabled):active {
		transform: scale(0.9);
		color: var(--accent2);
	}
	[data-press='grab'] {
		cursor: grab;
		touch-action: none;
	}
	[data-press='grab']:active {
		cursor: grabbing;
		color: var(--ink);
	}
</style>
