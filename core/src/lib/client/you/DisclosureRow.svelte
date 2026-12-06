<!-- G-36 §3's disclosure row: a native <details> whose <summary> reads as a C13 settings row (icon, label, helper,
  a chevron that turns when open), its body indented under the label. Opens and closes in place, no history. -->
<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';

	let {
		icon: Icon,
		label,
		helper,
		children
	}: { icon: Component; label: string; helper: string; children: Snippet } = $props();
</script>

<details class="disc">
	<summary>
		<Icon class="si" aria-hidden="true" />
		<span class="tx"><b>{label}</b><small>{helper}</small></span>
		<Back class="chev" aria-hidden="true" />
	</summary>
	<div class="open">{@render children()}</div>
</details>

<style>
	summary {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-xs) var(--enc-space-base);
		list-style: none;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover {
		background: var(--enc-color-surface-raised);
	}
	summary:focus-visible {
		outline-offset: calc(var(--enc-border-tube-pressed) * -1);
		border-radius: var(--enc-radius-md);
	}
	summary :global(.si) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-text-secondary);
	}
	.tx {
		display: grid;
		flex: 1;
		min-width: 0;
		gap: var(--enc-space-3xs);
		overflow-wrap: anywhere;
	}
	b {
		font-weight: var(--enc-font-weight-semibold);
	}
	/* C13's helper line height (SettingsRow's `.tx > small`, the prototype's `.setr small`). */
	small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		line-height: 1.35;
	}
	/* The back arrow pointing right, as C13's rows; turned down while open. */
	summary :global(.chev) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
		transform: scaleX(-1);
		transition: transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	details[open] summary :global(.chev) {
		transform: scaleX(-1) rotate(-90deg);
	}
	/* §3: under the label, past the icon. */
	.open {
		padding: 0 var(--enc-space-base) var(--enc-space-md)
			calc(var(--enc-space-base) + var(--enc-size-icon) + var(--enc-space-md));
		color: var(--enc-color-text-secondary);
	}
	.open :global(:is(ol, ul)) {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding-left: var(--enc-space-lg);
	}
	.open :global(p) {
		margin: 0;
	}
</style>
