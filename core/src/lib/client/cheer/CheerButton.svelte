<script lang="ts">
	// The pill Clap (02 C10): the Now bar's cheer, the wide band's and the accordion's first button. A tap is one
	// cheer, a press held streams them, and the combo shows as "×N" (NEW-08, `useCheerStream`).
	import { t } from '$lib/copy';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import { comboOn, type CheerSend } from './cheer-stream.svelte';
	import { holdToCheer, useCheerStream } from './useCheerStream.svelte';
	import ComboBadge from './ComboBadge.svelte';

	interface CheerButtonProps {
		/** The singer's first name, for the button's name. */
		name: string;
		sent?: boolean;
		pulse?: boolean;
		/** Offline (G-27 §5): shown, not pressable. */
		disabled?: boolean;
		/** Sends `n` claps. */
		onsend: CheerSend;
	}

	let { name, sent = false, pulse = false, disabled = false, onsend }: CheerButtonProps = $props();
	const stream = useCheerStream();
	const combo = $derived(comboOn(stream, 'clap'));
</script>

<button
	type="button"
	disabled={disabled}
	class="rx clap"
	data-rx="clap"
	data-sent={sent || undefined}
	data-pulse={pulse || undefined}
	data-combo={combo ? (combo >= 25 ? 'max' : combo >= 10 ? 'hot' : '') : undefined}
	aria-label={combo ? t.cheer.comboAria(t.cheer.clapFor(name), combo) : t.cheer.clapFor(name)}
	{@attach holdToCheer(
		() => 'clap',
		() => onsend
	)}
>
	<!-- From ×10 each cheer wiggles the icon once: keyed, so the animation restarts. -->
	{#key combo >= 10 ? combo : 0}<span class="ic" data-wiggle={combo >= 10 || undefined}
			><Clap aria-hidden="true" /></span
		>{/key}
	<span>{t.cheer.clap}</span>
	{#if combo}<ComboBadge n={combo} />{/if}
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
		/* A press held streams cheers: no text selection or callout under the thumb. */
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		touch-action: manipulation;
	}
	.rx :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
		color: var(--enc-color-accent-cheer);
	}
	/* Offline: the border goes dashed (G-27 §5). */
	.rx:disabled {
		border-style: dashed;
		cursor: default;
	}
	.rx span {
		white-space: nowrap;
	}
	.ic {
		display: inline-flex;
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
	/* NEW-08's combo (proto `.combo`): the icon tilts and grows; from ×10 the button glows, stronger from ×25. */
	.rx[data-combo] :global(svg) {
		transform: rotate(-10deg) scale(1.3);
	}
	.rx[data-combo='hot']::after {
		opacity: var(--enc-glow-opacity-rest);
	}
	.rx[data-combo='max']::after {
		box-shadow: var(--enc-glow-md);
		opacity: var(--enc-glow-opacity-full);
	}
	.ic[data-wiggle] {
		animation: wiggle var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes wiggle {
		33% {
			rotate: 4deg;
		}
		66% {
			rotate: -4deg;
		}
	}
	/* Reduced motion: no wiggle or tilt; the badge and glow stay. */
	@media (prefers-reduced-motion: reduce) {
		.rx[data-combo] :global(svg) {
			transform: none;
		}
		.ic[data-wiggle] {
			animation: none;
		}
	}
</style>
