<!-- ADM-SH-04 (R5-96, P1): the top bar's lock. Hover or keyboard focus shows "Signed in until {date}" after a short
  delay; a click or tap toggles it; Esc closes it. The words are the button's description; A-20 keeps the full line. -->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import { HOVER_OPEN_MS } from '$lib/components/enc/disclosure/InfoPop.svelte';

	let { text, label }: { text: string; label: string } = $props();
	const uid = $props.id();
	const tipId = `${uid}-tip`;
	let open = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const set = (next: boolean) => (clearTimeout(timer), (open = next));
	const later = (next: boolean) => {
		clearTimeout(timer);
		timer = setTimeout(() => (open = next), next ? HOVER_OPEN_MS : 0);
	};
	onDestroy(() => clearTimeout(timer));
</script>

<svelte:document onkeydown={(e) => e.key === 'Escape' && open && set(false)} />

<span class="lockt">
	<button
		type="button"
		aria-label={label}
		aria-describedby={tipId}
		aria-expanded={open}
		onclick={() => set(!open)}
		onpointerenter={(e) => e.pointerType === 'mouse' && later(true)}
		onpointerleave={(e) => e.pointerType === 'mouse' && later(false)}
		onfocus={() => later(true)}
		onblur={() => later(false)}><Lock aria-hidden="true" /></button
	>
	<span class="tip" id={tipId} role="tooltip" class:open={open}>{text}</span>
</span>

<style>
	.lockt {
		position: relative;
		display: inline-flex;
	}
	button {
		display: inline-grid;
		place-items: center;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		padding: 0;
		/* The prototype's `.iconb` (admin.css): a round raised button with a strong edge at rest (#5167). */
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: 50%;
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-secondary);
		cursor: pointer;
	}
	button:hover,
	button[aria-expanded='true'] {
		background: var(--enc-color-surface-pressed);
		color: var(--enc-color-text-primary);
	}
	button :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* Out of the bar's flow, under the lock; hidden by visibility, so it still names the button's description. */
	.tip {
		position: absolute;
		inset-block-start: 100%;
		inset-inline-end: 0;
		z-index: 1;
		margin-block-start: var(--enc-space-2xs);
		padding: var(--enc-space-xs) var(--enc-space-sm);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-raised);
		box-shadow: var(--enc-depth-toast);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-small);
		white-space: nowrap;
		visibility: hidden;
	}
	.tip.open {
		visibility: visible;
	}
</style>
