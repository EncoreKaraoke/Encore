<!-- Lean §3.6b P2 Details row: the row itself opens a panel under it, for more than one sentence or text with its own
  action. Native <details>, so Enter and Space toggle it and the expanded state is announced for free. Opening one
  does not close the others. Never a separate [Details] button. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';

	interface Props {
		label: string;
		/** Before the label: a status Tag or a row icon. */
		lead?: Snippet;
		children: Snippet;
		open?: boolean;
	}
	let { label, lead, children, open = $bindable(false) }: Props = $props();
</script>

<details class="setr" bind:open={open}>
	<summary
		>{@render lead?.()}<span class="tx"><b>{label}</b></span><span class="end"
			><Back class="chev" aria-hidden="true" /></span
		></summary
	>
	<div class="dp-panel">{@render children()}</div>
</details>

<style>
	.setr {
		display: block;
	}
	summary {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-xs) var(--enc-space-base);
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	.tx {
		flex: 1;
		min-width: 0;
	}
	.end {
		display: inline-flex;
		color: var(--enc-color-text-secondary);
	}
	.end :global(.chev) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: rotate(-90deg);
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.setr[open] .end :global(.chev) {
		transform: rotate(90deg);
	}
	.dp-panel {
		display: grid;
		gap: var(--enc-space-xs);
		justify-items: start;
		margin: 0 var(--enc-space-base) var(--enc-space-sm);
		padding: var(--enc-space-xs) var(--enc-space-sm);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	/* Reduced motion (the OS's or G-35's): the chevron turns without the sweep. */
	@media (prefers-reduced-motion: reduce) {
		.end :global(.chev) {
			transition: none;
		}
	}
	:global(html[data-motion='reduce']) .end :global(.chev) {
		transition: none;
	}
</style>
