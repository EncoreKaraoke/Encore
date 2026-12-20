<script lang="ts">
	// C4 Browse tile (02 C4): a crate or mood, as a link or as a pressed/unpressed choice.
	import type { Component } from 'svelte';

	interface BrowseTileProps {
		href?: string;
		label: string;
		caption?: string;
		icon?: Component;
		colour: 'cheer' | 'primary' | 'add' | 'late';
		pressed?: boolean;
		disabled?: boolean;
		/** The id of the line saying why a disabled choice waits (H-10 §5 offline), read with the tile. */
		describedby?: string;
		onclick?: () => void;
	}

	let {
		href,
		label,
		caption,
		icon: Icon,
		colour,
		pressed,
		disabled = false,
		describedby,
		onclick
	}: BrowseTileProps = $props();

	const tube = $derived(`--c: var(--enc-color-accent-${colour})`);
	const choose = () => {
		if (!disabled) onclick?.();
	};
</script>

{#snippet body()}
	{#if Icon}<span class="icon" aria-hidden="true"><Icon /></span>{/if}
	<b class="label">{label}</b>
	{#if caption}<small class="caption">{caption}</small>{/if}
{/snippet}

{#if href && !onclick}
	<!-- A disabled link stays focusable and says why in its caption (H-10 §3), so it keeps its role, not its href. -->
	<a
		class="tile"
		style={tube}
		href={disabled ? undefined : href}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? 0 : undefined}
		aria-disabled={disabled || undefined}
	>
		{@render body()}
	</a>
{:else}
	<button
		type="button"
		class="tile"
		style={tube}
		aria-pressed={pressed ?? false}
		aria-disabled={disabled || undefined}
		aria-describedby={(disabled && describedby) || undefined}
		onclick={choose}
	>
		{@render body()}
	</button>
{/if}

<style>
	.tile {
		appearance: none;
		box-sizing: border-box;
		width: 100%;
		min-height: calc(var(--enc-size-row) * 1.45);
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-line) solid var(--c);
		background: var(--enc-color-surface-base);
		--enc-glow-color: var(--c);
		box-shadow:
			var(--enc-glow-sm),
			inset var(--enc-glow-sm);
		color: var(--enc-color-text-primary);
		text-align: left;
		text-decoration: none;
		font: inherit;
		cursor: pointer;
		transition: transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.tile:active:not([aria-disabled]),
	.tile[aria-pressed='true'] {
		border-width: var(--enc-border-tube-pressed);
		background: var(--enc-color-surface-pressed);
		box-shadow:
			var(--enc-glow-md),
			inset var(--enc-glow-sm);
	}
	.tile:active:not([aria-disabled]) {
		transform: scale(0.98);
	}
	/* Reduced motion (the OS's or G-35's): no squeeze, only the border and fill change (C-12 §9, G-09). */
	@media (prefers-reduced-motion: reduce) {
		.tile {
			transition: none;
		}
		.tile:active:not([aria-disabled]) {
			transform: none;
		}
	}
	:global(html[data-motion='reduce']) .tile {
		transition: none;
	}
	:global(html[data-motion='reduce']) .tile:active:not([aria-disabled]) {
		transform: none;
	}
	.tile[aria-disabled] {
		border-style: dashed;
		box-shadow: none;
		cursor: not-allowed;
		color: var(--enc-color-text-secondary);
	}
	.icon {
		display: inline-flex;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--c);
	}
	.tile[aria-disabled] .icon {
		color: var(--enc-color-text-dim);
	}
	.icon :global(svg) {
		width: 100%;
		height: 100%;
	}
	.label {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		/* The prototype's `.btile b`. */
		line-height: var(--enc-font-line-height-sign);
		font-stretch: condensed;
		overflow-wrap: anywhere;
	}
	.caption {
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
</style>
