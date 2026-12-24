<!-- C8 Key stepper (02 C8, G-23, G-26): − value + in semitones, clamped here, so − and + disable at the limit
  rather than ignore the tap. Client-only (AR-06). -->
<script lang="ts">
	import Minus from '$lib/components/enc/icons/Minus.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { t } from '$lib/copy';
	import { tapOfflineSoon } from '$lib/components/enc/disclosure/tap-offline';

	interface Props {
		/** Semitones from the record's key, 0 = as recorded. */
		value: number;
		min: number;
		max: number;
		onchange: (v: number) => void;
		disabled?: boolean;
		/** S-01 §6: dimmed by the connection, so − and + stay focusable (aria-disabled) and a tap toasts. */
		offline?: boolean;
		/** C-BTN-02: required with `disabled`; shown below and linked by aria-describedby. */
		disabledReason?: string;
		/** A reason the screen shows once for several controls (its id), instead of `disabledReason`. */
		'aria-describedby'?: string;
		/** ENC-NGNOW-002: Now's row, − value + as round buttons with no box and no name under the value. */
		bare?: boolean;
	}
	let {
		value,
		min,
		max,
		onchange,
		disabled = false,
		offline = false,
		disabledReason,
		'aria-describedby': describedby,
		bare = false
	}: Props = $props();

	const reasonId = $props.id();
	// The names run "much lower" … "original" … "much higher" around the middle entry, whatever min and max are.
	const names = t.turn.key.name;
	const middle = Math.floor(names.length / 2);
	const name = $derived(names[Math.max(0, Math.min(names.length - 1, middle + value))]);
	const step = (d: number) => (offline ? tapOfflineSoon() : onchange(Math.max(min, Math.min(max, value + d))));
	const btn =
		'grid size-avatar-lg shrink-0 cursor-pointer place-items-center rounded-row bg-surface-raised p-[0] text-text-primary [border:var(--enc-border-line)_solid_var(--enc-color-border-strong)] transition-transform duration-tap ease-out enabled:active:scale-92 disabled:cursor-not-allowed disabled:bg-transparent disabled:text-text-dim disabled:border-dashed aria-disabled:cursor-not-allowed aria-disabled:bg-transparent aria-disabled:text-text-dim aria-disabled:border-dashed aria-disabled:active:scale-100 [&_svg]:size-icon-sm';
</script>

<div class="stepper grid gap-2xs" class:bare={bare}>
	<div
		role="group"
		aria-label={t.turn.sound.key}
		aria-describedby={disabled && disabledReason ? reasonId : describedby}
		class={bare
			? 'flex items-center gap-sm'
			: 'flex items-center justify-between gap-2xs rounded-md bg-surface-base p-2xs [border:var(--enc-border-hairline)_solid_var(--enc-color-border-subtle)]'}
	>
		<button
			type="button"
			class={btn}
			aria-label={t.turn.key.down}
			disabled={disabled || value <= min}
			aria-disabled={offline || undefined}
			onclick={() => step(-1)}
		>
			<Minus />
		</button>
		<!-- #3216: a fixed slot (the longest name, "a bit higher") with its text at the start, so a step changes only the
		  glyphs: centred words of another length would move, a layout shift (CLAIM 11). -->
		<p
			class={bare
				? 'm-[0] w-[3ch] shrink-0 text-center'
				: 'm-[0] w-[12ch] shrink-0 whitespace-nowrap text-start text-phone-min leading-label text-text-secondary'}
			aria-live="polite"
			aria-atomic="true"
		>
			<b class="block font-sign text-phone-title font-bold text-text-primary tabular-nums">
				{t.turn.key.value(value)}
			</b>
			{#if !bare}{name}{/if}
		</p>
		<button
			type="button"
			class={btn}
			aria-label={t.turn.key.up}
			disabled={disabled || value >= max}
			aria-disabled={offline || undefined}
			onclick={() => step(1)}
		>
			<Plus />
		</button>
	</div>
	{#if disabled && disabledReason}
		<span id={reasonId} class="text-phone-small text-text-secondary">{disabledReason}</span>
	{/if}
</div>

<style>
	/* Reflow (SC 1.4.10): when − value + can't share a row, the value takes its own row above − and +. The width is
	   the row's own: two 52 px buttons (avatar-lg), the 12ch slot in its 0.875rem text, gaps, padding and border
	   (#5419). A query can't read tokens and src/ has no raw px, so the buttons are 6.5rem. */
	.stepper {
		container: stepper / inline-size;
	}
	/* Now's `.kgrow`: round 48 px buttons. */
	.bare button {
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		border-radius: 50%;
	}
	@container stepper (width < calc(6.5rem + 10.5ch + 1.4rem + 0.125rem)) {
		:not(.bare) > [role='group'] {
			flex-wrap: wrap;
		}
		:not(.bare) > [role='group'] p {
			order: -1;
			flex-basis: 100%;
			/* On its own row the value leaves #3216's fixed slot and may wrap, so "a bit higher" stays inside the card. */
			width: auto;
			white-space: normal;
		}
	}
</style>
