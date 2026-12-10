<!-- C8 Guide switch (02 C8, G-23, G-26): Off / Low / Full as one single-choice toggle group, pressed in the late
  lilac. There is no "nothing selected": tapping the pressed option keeps it. Client-only (AR-06). The screen names
  the group, e.g. with aria-labelledby on its own heading. -->
<script lang="ts">
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { t } from '$lib/copy';
	import { tapOfflineSoon } from '$lib/components/enc/disclosure/tap-offline';

	type Guide = 'off' | 'low' | 'full';
	interface Props {
		value: Guide;
		onchange: (v: Guide) => void;
		disabled?: boolean;
		/** S-01 §6: dimmed by the connection, so aria-disabled and focusable, and a pick toasts instead. */
		offline?: boolean;
		/** C-BTN-02: required with `disabled`; shown below and linked by aria-describedby. */
		disabledReason?: string;
		'aria-labelledby'?: string;
		'aria-label'?: string;
		/** A reason the screen shows once for several controls (its id), instead of `disabledReason`. */
		'aria-describedby'?: string;
	}
	let { value, onchange, disabled = false, offline = false, disabledReason, ...rest }: Props = $props();

	const reasonId = $props.id();
	const OPTIONS: Guide[] = ['off', 'low', 'full'];
	// The group's own copy of the value, so a tap on the pressed option (which empties a single group) can be undone.
	// svelte-ignore state_referenced_locally
	let shown = $state<string>(value);
	$effect.pre(() => {
		shown = value;
	});
	function picked(v: string) {
		if (offline) {
			shown = value;
			tapOfflineSoon();
		} else if (!v) shown = value;
		else if (v !== value) onchange(v as Guide);
	}
	// Disabled swaps surfaces rather than fading (as C8 does): opacity drops the pressed label under 3 : 1.
	// The weight as `font-(--…)`: ToggleGroup.Item's cn() reads a weight name it does not know (`font-regular`) as a family and drops `font-sign` for it.
	// The tick is the prototype's `.seg` one: `icon-xs`, `3xs` from the word (the toggle's own are `icon-sm` and `xs`).
	// `!`: cn() keeps the toggle's gap and icon size beside these, and its gap comes later in the CSS.
	const item =
		'min-w-[0] gap-3xs! [&_svg]:size-icon-xs! font-sign font-(--enc-font-weight-bold) font-stretch-condensed text-text-secondary data-[state=on]:bg-accent-late data-[state=on]:text-text-on-neon data-[state=on]:glow-press data-[state=on]:[--enc-glow-color:var(--enc-color-accent-late)] disabled:opacity-100 disabled:text-text-dim data-[state=on]:disabled:bg-surface-pressed data-[state=on]:disabled:text-text-secondary data-[state=on]:disabled:shadow-none aria-disabled:cursor-not-allowed aria-disabled:text-text-dim data-[state=on]:aria-disabled:bg-surface-pressed data-[state=on]:aria-disabled:text-text-secondary data-[state=on]:aria-disabled:shadow-none';
</script>

<div class="guide grid gap-2xs">
	<ToggleGroup.Root
		type="single"
		bind:value={shown}
		onValueChange={picked}
		disabled={disabled}
		spacing="3xs"
		aria-describedby={disabled && disabledReason ? reasonId : undefined}
		class="grid w-full grid-cols-3 rounded-pill bg-surface-base p-3xs [border:var(--enc-border-hairline)_solid_var(--enc-color-border-subtle)]"
		{...rest}
	>
		{#each OPTIONS as option (option)}
			<!-- The pressed option carries a tick, as the prototype's `guideSeg` does. -->
			<ToggleGroup.Item value={option} class={item} aria-disabled={offline || undefined}
				>{#if option === shown}<Check aria-hidden="true" />{/if}{t.turn.guide[option]}</ToggleGroup.Item
			>
		{/each}
	</ToggleGroup.Root>
	{#if disabled && disabledReason}
		<span id={reasonId} class="text-phone-small text-text-secondary">{disabledReason}</span>
	{/if}
</div>

<style>
	/* Reflow (SC 1.4.10): the three segments stack when their row can't hold them. The query is in em, so only large
	   text on a narrow phone (320 at 200 %) reaches it. */
	.guide {
		container: guide / inline-size;
	}
	@container guide (width < 9em) {
		.guide :global([data-slot='toggle-group']) {
			grid-template-columns: minmax(0, 1fr);
			border-radius: var(--enc-radius-md);
		}
	}
</style>
