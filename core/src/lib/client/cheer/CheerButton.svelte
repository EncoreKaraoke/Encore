<script lang="ts">
	// The pill Clap (02 C10): the Now bar's cheer and the accordion's first button. Rests on "Nice!" while cooling down.
	import { t } from '$lib/copy';
	import Clap from '$lib/components/enc/icons/Clap.svelte';

	interface CheerButtonProps {
		/** The singer's first name, for the button's name. */
		name: string;
		resting: boolean;
		sent?: boolean;
		pulse?: boolean;
		/** Offline (G-27 §5): shown, not pressable. Resting is `aria-disabled` instead, so keyboard focus stays. */
		disabled?: boolean;
		onclick: () => void;
	}

	let { name, resting, sent = false, pulse = false, disabled = false, onclick }: CheerButtonProps = $props();
</script>

<button
	type="button"
	disabled={disabled}
	aria-disabled={resting || undefined}
	class="rx clap"
	data-rx="clap"
	data-sent={sent || undefined}
	data-pulse={pulse || undefined}
	aria-label={resting ? t.cheer.niceAria : t.cheer.clapFor(name)}
	onclick={() => {
		if (!resting) onclick();
	}}
>
	<Clap aria-hidden="true" />
	<span>{resting ? t.cheer.nice : t.cheer.clap}</span>
</button>

<style>
	.rx {
		position: relative;
		appearance: none;
		flex: 1 1 0;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-2xs);
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-2xs);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-accent-cheer);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-bold);
		cursor: pointer;
	}
	.rx :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
		color: var(--enc-color-accent-cheer);
	}
	/* Resting or offline: the border goes dashed (G-27 §5). */
	.rx:disabled,
	.rx[aria-disabled='true'] {
		border-style: dashed;
		cursor: default;
	}
	.rx span {
		white-space: nowrap;
	}
	/* Sent and the room pulse animate only a pseudo-element's opacity (DS-24), never box-shadow. */
	.rx::before,
	.rx::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		opacity: 0;
		pointer-events: none;
	}
	.rx::before {
		background: var(--enc-color-accent-cheer-halo);
	}
	.rx::after {
		--enc-glow-color: var(--enc-color-accent-cheer);
		box-shadow: var(--enc-glow-sm);
	}
	.rx[data-sent]::before,
	.rx[data-pulse]::after {
		animation: rx-flash var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes rx-flash {
		50% {
			opacity: 1;
		}
	}
</style>
