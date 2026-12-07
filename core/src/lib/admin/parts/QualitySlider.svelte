<!-- A-08 §4 QualitySlider: Faster ↔ Better over a few model steps. Its output names the model, or "Custom · model" for
  a hand-picked model on no step; the thumb's `aria-valuetext` adds the step to it (A-08-AT-10). Saves on commit. -->
<script lang="ts">
	import FieldSlider from '$lib/ui/FieldSlider.svelte';
	import { t } from '$lib/copy/en-admin';

	interface Props {
		label: string;
		help: string;
		/** Each step's name, Faster first. */
		steps: string[];
		/** The current step, or -1 when the model is on none. */
		value: number;
		/** The current model's name, for the output. */
		model: string;
		disabledReason?: string;
		/** A refused save rejects, and the thumb goes back to `value`. */
		onchange: (step: number) => Promise<unknown>;
	}
	let { label, help, steps, value, model, disabledReason, onchange }: Props = $props();

	const q = t.admin.jobs.quality;
	const id = $props.id();
	/** Controlled (FieldSlider's header): the thumb follows a move, then `value` again once the save settles. */
	let draft = $state<number | null>(null);
	const commit = (v: number) =>
		void onchange(v)
			.catch(() => {})
			.finally(() => (draft = null));
	const spoken = $derived(q.output(value >= 0 ? steps[value]! : q.custom, model));
	/** Less text: on a step the ends already say Faster and Better, so the readout names only the model. */
	const output = $derived(value >= 0 ? model : spoken);

	/** The thumb is the element with `role="slider"`; the ends are hidden from it, so its words keep the step. */
	function valueText(root: Element) {
		root.querySelector('[data-slot="slider-thumb"]')?.setAttribute('aria-valuetext', spoken);
	}
</script>

<!-- The prototype's slider row (admin.js `slider()`): the name and its help, then the rail, then Faster, the step and
  model, Better on one line. -->
<div class="qs" {@attach valueText}>
	<span class="tx">
		<!-- The thumb carries the name (FieldSlider), so this visible copy isn't read a second time. -->
		<span class="label" id="{id}-l" aria-hidden="true">{label}</span>
		<small class="help">{disabledReason ?? help}</small>
	</span>
	<FieldSlider
		label={label}
		type="single"
		min={0}
		max={steps.length - 1}
		step={1}
		bind:value={() => draft ?? Math.max(0, value), (v) => (draft = v as number)}
		disabled={Boolean(disabledReason)}
		onValueCommit={(v) => commit(v as number)}
	/>
	<div class="ends">
		<span aria-hidden="true">{q.faster}</span>
		<output for="{id}-l" class="out">{output}</output>
		<span aria-hidden="true">{q.better}</span>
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
		line-height: 1.35;
	}
	/* The prototype's native range: a thin rail, the add accent filled, a small filled thumb. */
	.qs :global([data-slot='slider']) {
		--thumb-r: calc(var(--enc-size-icon-xs) / 2);
		min-height: var(--enc-size-tap-min);
		/* A native range's own 2px margin, which the prototype's keeps: at its full width it sits 2px right. */
		margin-block: 0 calc(var(--enc-border-hairline) * 2);
		margin-inline: calc(var(--enc-border-hairline) * 2) calc(var(--enc-border-hairline) * -2);
	}
	.qs :global([data-slot='slider-thumb']) {
		inline-size: var(--enc-size-icon-xs);
		block-size: var(--enc-size-icon-xs);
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
	.out {
		font-weight: var(--enc-font-weight-bold);
		text-align: center;
	}
</style>
