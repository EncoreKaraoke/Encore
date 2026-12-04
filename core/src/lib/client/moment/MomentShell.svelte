<script lang="ts">
	// The full-screen moment column (02 C16, C-MOM-01): S-02, S-03, S-09, S-11 and G-01/G-03. One disc or sign, one
	// title and one paragraph, then the pinned actions, which stay in view at 320 × 640 at 130 % (R4A-01).
	import type { Component, Snippet } from 'svelte';

	interface MomentShellProps {
		icon?: Component;
		tone?: 'default' | 'late' | 'err';
		spinner?: boolean;
		sign?: string;
		title?: string;
		text?: string;
		/** The ConnectionBanner, first in the column. */
		banner?: Snippet;
		children?: Snippet;
		actions?: Snippet;
		/** The spinner's accessible name (S-09 "Waiting for the box"). */
		busyLabel?: string;
	}

	let {
		icon: Icon,
		tone = 'default',
		spinner = false,
		sign,
		title,
		text,
		banner,
		children,
		actions,
		busyLabel
	}: MomentShellProps = $props();
</script>

<main data-ui="enc" data-region="moment" class="moment">
	{@render banner?.()}
	<div class="body">
		<div class="head" data-region="moment-head">
			{#if spinner}
				<span class="disc" role="status" aria-label={busyLabel}><span class="spin" aria-hidden="true"></span></span>
			{:else if Icon}
				<span class="disc {tone}" aria-hidden="true"><Icon /></span>
			{/if}
			{#if sign}
				<h1 class="sign">{sign}</h1>
			{:else if title}
				<h2 class="title">{title}</h2>
			{/if}
			{#if text}<p class="text">{text}</p>{/if}
		</div>
		{@render children?.()}
	</div>
	{#if actions}
		<div class="actions" data-region="moment-actions">{@render actions()}</div>
	{/if}
</main>

<style>
	.moment {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		width: 100%;
		margin-inline: auto;
	}
	.body {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.head {
		display: grid;
		justify-items: start;
		gap: var(--enc-space-md);
		padding-top: var(--enc-space-2xl);
	}
	.disc {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--enc-color-surface-raised);
		border: var(--enc-border-line) solid var(--enc-color-accent-add);
		color: var(--enc-color-accent-add);
	}
	.disc.late {
		border-color: var(--enc-color-accent-late);
		color: var(--enc-color-accent-late);
	}
	.disc.err {
		border-color: var(--enc-color-status-error-fg);
		color: var(--enc-color-status-error-fg);
	}
	.disc :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
	}
	.spin {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		border-top-color: var(--enc-color-accent-add);
		animation: moment-spin var(--enc-motion-duration-spin) linear infinite;
	}
	@keyframes moment-spin {
		to {
			transform: rotate(1turn);
		}
	}
	.sign {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-phone-display);
		font-stretch: condensed;
		line-height: 1;
		color: var(--enc-phase-accent);
		overflow-wrap: anywhere;
	}
	.title {
		margin: 0;
		font-size: calc(var(--enc-font-size-phone-title) * 1.25);
		line-height: var(--enc-font-line-height-snug);
		overflow-wrap: anywhere;
	}
	.text {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* Pinned: the primary stays in the viewport however long the body is. */
	.actions {
		margin-top: auto;
		position: sticky;
		bottom: 0;
		display: grid;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-lg) 0 var(--enc-space-md);
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg) var(--enc-space-lg));
	}
	/* 1.3 phones wide from breakpoint.tablet, centred; centred both ways from breakpoint.wide. */
	@media (width > 37.5em) {
		.moment {
			max-width: calc(var(--enc-size-phone) * 1.3);
		}
	}
	@media (width >= 64em) {
		.moment {
			justify-content: center;
		}
		.actions {
			margin-top: 0;
			position: static;
		}
	}
</style>
