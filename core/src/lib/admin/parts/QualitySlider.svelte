<!-- A-08 §4 QualitySlider: Faster ↔ Better over a few model steps. The readout between the ends and the thumb's
  `aria-valuetext` say the same: the step (or "Custom") and the model, following a drag (A-08-AT-10, #5202). Saves
  on commit. -->
<script lang="ts">
	import FieldSlider from '$lib/ui/FieldSlider.svelte';
	import { t } from '$lib/copy/en-admin';

	interface Props {
		label: string;
		help?: string;
		/** Each step's name, Faster first. */
		steps: string[];
		/** Each step's model name, in the same order. */
		models: string[];
		/** The current step, or -1 when the model is on none. */
		value: number;
		/** The current model's name, for a model on no step. */
		model: string;
		/** Where the thumb sits when `value` is -1: the nearest step by rank. */
		nearest?: number;
		disabledReason?: string;
		/** A refused save rejects, and the thumb goes back to `value`. */
		onchange: (step: number) => Promise<unknown>;
	}
	let { label, help, steps, models, value, model, nearest = 0, disabledReason, onchange }: Props = $props();

	const q = t.admin.jobs.quality;
	/** Controlled (FieldSlider's header): the thumb follows a move, then `value` again once the save settles. */
	let draft = $state<number | null>(null);
	const commit = (v: number) =>
		void onchange(v)
			.catch(() => {})
			.finally(() => (draft = null));
	const spoken = $derived(
		draft !== null ? q.output(steps[draft]!, models[draft]!) : q.output(value >= 0 ? steps[value]! : q.custom, model)
	);

	/** The thumb is the element with `role="slider"`; the ends are hidden from it, so its words say the step. */
	function valueText(root: Element) {
		root.querySelector('[data-slot="slider-thumb"]')?.setAttribute('aria-valuetext', spoken);
	}
</script>

<!-- The prototype's slider row (admin.js `slider()`): the name (and why it's off, when it is), then the rail, then
  Faster and Better at its ends. -->
<div class="qs" {@attach valueText}>
	<span class="tx">
		<!-- The thumb carries the name (FieldSlider), so this visible copy isn't read a second time. -->
		<span class="label" aria-hidden="true">{label}</span>
		{#if disabledReason ?? help}<small class="help">{disabledReason ?? help}</small>{/if}
	</span>
	<FieldSlider
		label={label}
		type="single"
		min={0}
		max={steps.length - 1}
		step={1}
		bind:value={() => draft ?? (value >= 0 ? value : nearest), (v) => (draft = v as number)}
		disabled={Boolean(disabledReason)}
		onValueCommit={(v) => commit(v as number)}
	/>
	<div class="ends" aria-hidden="true">
		<span>{q.faster}</span>
		<output>{spoken}</output>
		<span>{q.better}</span>
	</div>
</div>

<style>
	/* A row of its card (admin.css `.setr.stack` and `.qs`), not a card of its own. */
	.qs {
		display: grid;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-xs) var(--enc-space-base);
		min-height: var(--enc-size-row);
	}
	/* admin.css `.setr{border:0}` beats `.setcard>*+*`: a row has no divider over it. */
	:global(.setcard) > .qs {
		border-top: 0;
	}
	.tx {
		display: grid;
		gap: var(--enc-space-3xs);
	}
	.label {
		font-weight: var(--enc-font-weight-semibold);
	}
	.help {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		line-height: var(--enc-font-line-height-hint);
	}
	/* The prototype's native range: a thin rail, the add accent filled, a small filled thumb. */
	.qs :global([data-slot='slider']) {
		--thumb-r: calc(var(--enc-size-icon-xs) / 2);
		min-height: var(--enc-size-tap-min);
		/* A native range's own 2px margin, which the prototype's keeps: 2px lower, and at its full width 2px right. */
		margin-block: calc(var(--enc-border-hairline) * 2);
		margin-inline: calc(var(--enc-border-hairline) * 2) calc(var(--enc-border-hairline) * -2);
	}
	/* The dot inside the 44 px thumb (`ui/slider`), sized by --thumb-r above. */
	.qs :global([data-slot='slider-thumb']::before) {
		border: 0;
		background: var(--enc-color-accent-add);
	}
	.qs :global([data-slot='slider-range']) {
		background: var(--enc-color-accent-add);
	}
	.ends {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--enc-space-xs);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
