<!-- C8 Guide switch (02 C8, G-23, G-26): Off / Low / Full as one single-choice toggle group, pressed in the late
  lilac. There is no "nothing selected": tapping the pressed option keeps it. Client-only (AR-06). The screen names
  the group, e.g. with aria-labelledby on its own heading. With `onlevel`, a ⋯ beside the group opens a fine level
  slider under it (#5489, owner ruling: the quick choices stay, the power option sits one tap away). -->
<script lang="ts">
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import More from '$lib/components/enc/icons/More.svelte';
	import FieldSlider from '$lib/ui/FieldSlider.svelte';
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
		/** The exact level, 0..1 (null: the room's default, shown as 0 until set). Read only with `onlevel`. */
		level?: number | null;
		/** #5489: the fine slider's level, 0..1, sent once the guest settles (FieldSlider's commit). */
		onlevel?: (level: number) => void;
	}
	let {
		value,
		onchange,
		disabled = false,
		offline = false,
		disabledReason,
		level = null,
		onlevel,
		...rest
	}: Props = $props();

	const reasonId = $props.id();
	const fineId = `${reasonId}-fine`;
	let fineOpen = $state(false);
	// The thumb follows a drag at once. Any level from outside (a chip, another phone, a rollback) resets it, so the
	// room's level wins over a drag left unsent (#5489).
	let draft = $derived.by<number | null>(() => {
		void level;
		return null;
	});
	const pct = $derived(draft ?? Math.round((level ?? 0) * 100));
	function commitLevel(v: number) {
		draft = null;
		if (offline) tapOfflineSoon();
		else if (v / 100 !== level) onlevel?.(v / 100);
	}
	/** The thumb says the level as a percentage, not a bare number. */
	function valueText(root: Element) {
		root.querySelector('[data-slot="slider-thumb"]')?.setAttribute('aria-valuetext', t.turn.guidePct(pct));
	}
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
	<div class="row flex items-center gap-2xs">
		<ToggleGroup.Root
			type="single"
			bind:value={shown}
			onValueChange={picked}
			disabled={disabled}
			spacing="3xs"
			aria-describedby={disabled && disabledReason ? reasonId : undefined}
			class="grid min-w-[0] flex-1 grid-cols-3 rounded-pill bg-surface-base p-3xs [border:var(--enc-border-hairline)_solid_var(--enc-color-border-subtle)]"
			{...rest}
		>
			{#each OPTIONS as option (option)}
				<!-- The pressed option carries a tick, as the prototype's `guideSeg` does. -->
				<ToggleGroup.Item value={option} class={item} aria-disabled={offline || undefined}
					>{#if option === shown}<Check aria-hidden="true" />{/if}{t.turn.guide[option]}</ToggleGroup.Item
				>
			{/each}
		</ToggleGroup.Root>
		{#if onlevel}
			<button
				type="button"
				class="grid size-tap shrink-0 cursor-pointer place-items-center rounded-pill bg-surface-base p-[0] text-text-secondary [border:var(--enc-border-hairline)_solid_var(--enc-color-border-subtle)] aria-expanded:text-text-primary disabled:cursor-not-allowed disabled:text-text-dim [&_svg]:size-icon-sm"
				data-act="guide-more"
				aria-label={t.turn.guideMore}
				aria-expanded={fineOpen}
				aria-controls={fineOpen ? fineId : undefined}
				disabled={disabled}
				onclick={() => (fineOpen = !fineOpen)}
			>
				<More aria-hidden="true" />
			</button>
		{/if}
	</div>
	{#if onlevel && fineOpen && !disabled}
		<div id={fineId} class="fine flex items-center gap-xs" {@attach valueText}>
			<!-- Seen, beside the thumb FieldSlider names with the same words. -->
			<span class="lab shrink-0 text-phone-small text-text-secondary" aria-hidden="true">{t.turn.guideLevel}</span>
			<FieldSlider
				class="w-auto min-w-[0] flex-1"
				label={t.turn.guideLevel}
				type="single"
				min={0}
				max={100}
				step={1}
				bind:value={() => pct, (v) => (draft = v as number)}
				onValueCommit={(v) => commitLevel(v as number)}
			/>
			<span class="w-[4ch] shrink-0 text-end text-phone-small tabular-nums text-text-secondary" aria-hidden="true"
				>{t.turn.guidePct(pct)}</span
			>
		</div>
	{/if}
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
	/* The fine level's label goes above the slider and readout when one line can't hold all three (320 at 200 %). */
	@container guide (width < 12em) {
		.fine {
			flex-wrap: wrap;
		}
		.fine .lab {
			flex-basis: 100%;
		}
	}
</style>
