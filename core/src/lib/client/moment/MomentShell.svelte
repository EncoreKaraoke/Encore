<script lang="ts">
	// The full-screen moment column (02 C16, C-MOM-01): S-02, S-03, S-09, S-11 and G-01/G-03. One disc or sign, one
	// title and one paragraph, then the pinned actions, which stay in view at 320 × 640 at 130 % (R4A-01).
	import type { Component, Snippet } from 'svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface MomentShellProps {
		icon?: Component;
		tone?: 'default' | 'late' | 'err';
		spinner?: boolean;
		sign?: string;
		title?: string;
		text?: string;
		/** The ConnectionBanner, first in the column; by default the shell's, on a route that owns it (OWN_BANNER). */
		banner?: Snippet;
		children?: Snippet;
		actions?: Snippet;
		/** The spinner's accessible name (S-09 "Waiting for the box"). */
		busyLabel?: string;
		/** The screen's id on the root, `data-screen` (S-02, S-03…). */
		screen?: string;
		/** The sign's neon glow in `accent.late`, humming with the phase (S-07 §3, §9). */
		glow?: boolean;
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
		busyLabel,
		screen,
		glow = false
	}: MomentShellProps = $props();
</script>

<!-- The heading takes focus on arrival (C-MOM, S-02 §6), so it is focusable but not a Tab stop. -->
<main data-region="moment" data-screen={screen} class="moment">
	{#if banner}{@render banner()}{:else}<ScreenBanner />{/if}
	<div class="body">
		<div class="head" data-region="moment-head">
			{#if Icon}
				<span class="disc {tone}" aria-hidden="true"><Icon /></span>
			{:else if spinner}
				<span class="spin" role="status" aria-label={busyLabel}></span>
			{/if}
			{#if sign}
				<h1 class={['sign', glow && 'neon-text glow']} data-t={glow ? sign : undefined} tabindex="-1">{sign}</h1>
			{:else if title}
				<h1 class="title" tabindex="-1">{title}</h1>
			{/if}
			<!-- Through DotLine (DL-BLD-78): Night saved's "9 songs · 6 singers · 49 cheers" never wraps on a dot (#5387). -->
			{#if text}<p class="text"><DotLine text={text} /></p>{/if}
			<!-- With a disc too, the spinner comes under the paragraph (G-01's Finding, app.js:933-936). -->
			{#if spinner && Icon}<span class="spin" role="status" aria-label={busyLabel}></span>{/if}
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
		/* The room's ground and glow belong to the page around the column (EncShell, S-02's root), not to it. */
		background: none;
		/* Its width in its own text size, for the actions below (#5805). */
		container: screen / inline-size;
	}
	.body {
		min-width: 0;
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
	/* A bare ring, no disc, its right side open (S-09 §3; the prototype's `.fullmo .spin`). */
	.spin {
		box-sizing: border-box;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		border: var(--enc-border-tube-pressed) solid var(--enc-color-accent-add);
		border-right-color: transparent;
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
		/* The prototype's `h1` with its `.neon` word: white on its coloured glow, slightly tight. */
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	/* The neon behind the sign (glow.css `neon-text`) breathes with the phase's hum, as opacity only (DS-24). */
	.glow {
		--enc-glow-color: var(--enc-color-accent-late);
	}
	.glow::before {
		/* The copy is light, not words: an empty alt keeps it out of the heading's name. */
		content: attr(data-t) / '';
		/* At rest, the phase's glow strength of the text glow (the prototype's `.neon::before`). */
		opacity: calc(var(--enc-glow-opacity-text) * var(--enc-phase-glow-strength));
		animation: moment-hum var(--enc-phase-hum) var(--enc-motion-easing-hum) infinite;
	}
	/* The prototype's `hum`: between the rest level and full, at the phase's strength; never out. */
	@keyframes moment-hum {
		0%,
		100% {
			opacity: calc(var(--enc-glow-opacity-rest) * var(--enc-phase-glow-strength));
		}
		50% {
			opacity: var(--enc-phase-glow-strength);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.glow::before {
			animation: none;
		}
	}
	.title {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		/* The prototype's `.fullmo h2.big` takes its plain h2 rule: `.top h2.big`'s ×1.25 never reaches it. */
		font-size: var(--enc-font-size-phone-heading);
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		overflow-wrap: anywhere;
	}
	/* H-09 §3: at 320 × 130 % the sign drops a size, to the heading's, as the title below does (#5387). */
	@media (width < 22.5em) {
		:global(html[data-text='130']) .sign {
			font-size: var(--enc-font-size-phone-heading);
		}
	}
	/* At 130 % the title steps down to the plain title size, so the pinned action stays in view at 320 (S-02 §3). */
	:global(html[data-text='130']) .title {
		font-size: var(--enc-font-size-phone-title);
	}
	.text {
		margin: 0;
		max-width: var(--enc-size-measure);
		font-size: var(--enc-font-size-phone-body);
		line-height: var(--enc-font-line-height-body);
		text-wrap: pretty;
		/* S-07's "{name} ended the night" wraps a 63-character name rather than widening the page (#3723). */
		overflow-wrap: anywhere;
		color: var(--enc-color-text-secondary);
	}
	/* Focus lands here only by script, on arrival; it is not a Tab stop, so it draws no ring. */
	.title:focus-visible,
	.sign:focus-visible {
		outline: none;
	}
	/* Pinned: the primary stays in the viewport however long the body is. */
	.actions {
		margin-top: auto;
		position: sticky;
		bottom: 0;
		display: grid;
		gap: var(--enc-space-sm);
		/* The column's own bottom padding is the gap under the button, as the prototype's `.go.stick`. */
		padding: var(--enc-space-lg) 0 0;
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg) var(--enc-space-lg));
	}
	/* #5805: at 200 % text the actions follow the body instead, so they never cover its cards (as On deck's, #5402). */
	@container screen (width < 12em) {
		.actions {
			position: static;
		}
	}
	/* 1.3 phones wide from breakpoint.tablet, centred; centred both ways from breakpoint.wide. */
	@media (width > 37.5em) {
		.moment {
			/* 1.3 phones of content, its padding outside them, as the prototype's `--colw`. */
			max-width: calc(var(--enc-size-phone) * 1.3 + 2 * var(--enc-space-base));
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
