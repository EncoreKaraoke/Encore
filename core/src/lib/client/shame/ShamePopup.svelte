<!-- G-06 §12 (D-49): the banned-song popup on the design system's Dialog (C9's one stated exception), not a new
  component: bits-ui's alert variant of it, which is what gives `role=alertdialog`, with the patched scrim. Labelled by
  the headline, described by the body, focus on Pick something else and kept inside, returned on close. Esc and a scrim
  tap are Fine.... Centred, at most 320 wide; a 360 ms flicker in from 0.96, a fade when motion is reduced. -->
<script lang="ts">
	import { AlertDialog } from '$lib/components/ui/primitives';
	import DialogOverlay from '$lib/components/ui/dialog/dialog-overlay.svelte';
	import { Button } from '$lib/components/ui/button';
	import { t } from '$lib/copy';
	import { shamePopup, type ShamePopup } from './shame.svelte';

	/** The page's popup; the gallery hands in its own, with a pool of its own. */
	let { popup = shamePopup }: { popup?: ShamePopup } = $props();

	/** Where the title sits in the sentence, so it can be set in italics without a second copy key. */
	const [before, after] = t.shame.body('\u0000').split('\u0000');
	let pick = $state<HTMLElement | null>(null);
	const open = $derived(popup.open);
</script>

<AlertDialog.Root open={!!open} onOpenChange={(o) => void (!o && popup.close(false))}>
	{#if open}
		<AlertDialog.Portal>
			<DialogOverlay />
			<AlertDialog.Content
				data-region="shame"
				data-shame={open.shame}
				class="shame"
				interactOutsideBehavior="close"
				onOpenAutoFocus={(e) => {
					e.preventDefault();
					pick?.focus();
				}}
				onCloseAutoFocus={(e) => e.preventDefault()}
			>
				<svg class="ban" viewBox="0 0 24 24" aria-hidden="true">
					<circle cx="12" cy="12" r="9" />
					<path d="M5.6 5.6l12.8 12.8" />
				</svg>
				<AlertDialog.Title level={2} class="headline">{open.headline}</AlertDialog.Title>
				<AlertDialog.Description class="body">{before}<i>{open.title}</i>{after}</AlertDialog.Description>
				{#if open.shame === 'builtin'}
					<p class="gag" aria-hidden="true">{t.shame.builtin.gag}</p>
				{/if}
				<div class="actions">
					<Button bind:ref={pick} variant="primary" size="action" block onclick={() => void popup.close(true)}
						>{t.shame.pick}</Button
					>
					<Button variant="quiet" size="action" block onclick={() => void popup.close(false)}>{t.shame.fine}</Button>
				</div>
			</AlertDialog.Content>
		</AlertDialog.Portal>
	{/if}
</AlertDialog.Root>

<style>
	/* The content is rendered by the primitive, so its class is reached globally, under this region only. */
	:global([data-region='shame'].shame) {
		position: fixed;
		top: 50%;
		left: 50%;
		translate: -50% -50%;
		z-index: 50;
		box-sizing: border-box;
		display: grid;
		justify-items: center;
		gap: var(--enc-space-md);
		/* G-06 §12's 320 cap, as 320 of the reference 390 phone. shortcut: no size token holds 320; use one if the design
		   adds it. */
		width: min(var(--enc-size-phone) * 32 / 39, 100% - 2 * var(--enc-space-base));
		max-height: calc(100dvh - 2 * var(--enc-space-base));
		overflow-y: auto;
		padding: var(--enc-space-lg) var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-tube) solid var(--enc-color-accent-cheer);
		--enc-glow-color: var(--enc-color-accent-cheer);
		box-shadow:
			var(--enc-glow-md),
			inset var(--enc-glow-sm);
		color: var(--enc-color-text-primary);
		text-align: center;
		animation:
			shame-flicker var(--enc-motion-duration-shame) steps(1) both,
			shame-in var(--enc-motion-duration-shame) var(--enc-motion-easing-out) both;
	}
	@media (prefers-reduced-motion: reduce) {
		:global([data-region='shame'].shame) {
			animation: shame-fade var(--enc-motion-duration-tap) linear both;
		}
	}
	:global([data-region='shame'] .ban) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		fill: none;
		stroke: var(--enc-color-accent-cheer);
		stroke-width: 2;
		stroke-linecap: round;
	}
	:global([data-region='shame'] .headline) {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
		color: var(--enc-color-sign-orange-tube);
		/* The sign's neon: its own glow, as a shadow, so the name read aloud is the line once. */
		text-shadow: 0 0 var(--enc-glow-blur-text) var(--enc-color-accent-cheer);
		text-wrap: balance;
	}
	:global([data-region='shame'] .body) {
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	:global([data-region='shame'] .gag) {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-small);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
		text-decoration: line-through var(--enc-border-tube) var(--enc-color-accent-cheer);
	}
	:global([data-region='shame'] .actions) {
		display: grid;
		gap: var(--enc-space-sm);
		width: 100%;
	}
	/* Two false starts, then it holds (G-06 §12). */
	@keyframes -global-shame-flicker {
		0% {
			opacity: 0;
		}
		15% {
			opacity: 1;
		}
		25% {
			opacity: 0;
		}
		45% {
			opacity: 1;
		}
		55% {
			opacity: 0;
		}
		70% {
			opacity: 1;
		}
	}
	@keyframes -global-shame-in {
		from {
			transform: scale(0.96);
		}
		to {
			transform: scale(1);
		}
	}
	@keyframes -global-shame-fade {
		from {
			opacity: 0;
		}
	}
</style>
