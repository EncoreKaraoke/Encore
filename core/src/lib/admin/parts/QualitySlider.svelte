<!-- A-08 §4 QualitySlider: Faster ↔ Better over a few model steps. Its output says the step and the model, or "Custom"
  for a hand-picked model on no step, and the thumb's `aria-valuetext` reads the same (A-08-AT-10). Saves on commit. -->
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
	const output = $derived(q.output(value >= 0 ? steps[value]! : q.custom, model));

	/** The thumb is the element with `role="slider"`, so the value's words go there. */
	function valueText(root: Element) {
		root.querySelector('[data-slot="slider-thumb"]')?.setAttribute('aria-valuetext', output);
	}
</script>

<div class="qs" {@attach valueText}>
	<!-- The thumb carries the name (FieldSlider), so this visible copy isn't read a second time. -->
	<span class="label" id="{id}-l" aria-hidden="true">{label}</span>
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
	<div class="ends" aria-hidden="true"><span>{q.faster}</span><span>{q.better}</span></div>
	<output for="{id}-l" class="out">{output}</output>
	<small class="help">{disabledReason ?? help}</small>
</div>

<style>
	.qs {
		display: grid;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.label {
		font-weight: var(--enc-font-weight-semibold);
	}
	.ends {
		display: flex;
		justify-content: space-between;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.out {
		font-weight: var(--enc-font-weight-semibold);
	}
	.help {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
