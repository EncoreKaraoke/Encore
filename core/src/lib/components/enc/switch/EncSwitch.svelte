<!-- ENC-NGF-006 switch (shell.md, the prototype's `.tog`): an on/off that applies in place. A button with
  role="switch", so a tap, Enter and Space all flip it and `aria-checked` says where it is; the knob carries a ✓ when
  on, so the state never rests on colour alone. -->
<script lang="ts">
	import Check from '$lib/components/enc/icons/Check.svelte';

	interface Props {
		checked: boolean;
		/** The switch's name, when no visible label names it by `aria-labelledby`. */
		label?: string;
		'aria-labelledby'?: string;
		disabled?: boolean;
		onchange: (checked: boolean) => void;
	}
	let { checked, label, 'aria-labelledby': labelledby, disabled = false, onchange }: Props = $props();
</script>

<button
	type="button"
	class="sw"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	aria-labelledby={labelledby}
	disabled={disabled}
	onclick={() => onchange(!checked)}
>
	<span class="knob"><Check aria-hidden="true" /></span>
</button>

<style>
	.sw {
		appearance: none;
		position: relative;
		flex: none;
		padding: 0;
		cursor: pointer;
		width: var(--enc-size-art-row);
		height: calc(var(--enc-size-avatar) + var(--enc-space-3xs));
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-bezel);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		transition:
			background-color var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			box-shadow var(--enc-motion-duration-ui);
	}
	/* The track is shorter than a tap, so its hit area grows to size.tap-min, unseen. */
	.sw::before {
		content: '';
		position: absolute;
		inset: calc((100% - var(--enc-size-tap-min)) / 2) 0;
	}
	.knob {
		position: absolute;
		top: 50%;
		left: var(--enc-space-3xs);
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--enc-color-text-secondary);
		color: var(--enc-color-accent-add);
		transform: translateY(-50%);
		transition:
			transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			background-color var(--enc-motion-duration-ui);
	}
	.knob :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		stroke-width: var(--enc-border-tube-pressed);
		opacity: 0;
	}
	.sw[aria-checked='true'] {
		background: var(--enc-color-accent-add);
		border-color: var(--enc-color-accent-add);
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
	}
	.sw[aria-checked='true'] .knob {
		background: var(--enc-color-text-on-neon);
		transform: translate(
			calc(var(--enc-size-art-row) - var(--enc-size-icon) - var(--enc-space-3xs) * 2 - var(--enc-border-line) * 2),
			-50%
		);
	}
	.sw[aria-checked='true'] .knob :global(svg) {
		opacity: 1;
	}
	.sw:disabled {
		cursor: not-allowed;
		opacity: var(--enc-opacity-disabled);
	}
	@media (prefers-reduced-motion: reduce) {
		.sw,
		.knob {
			transition: none;
		}
	}
</style>
