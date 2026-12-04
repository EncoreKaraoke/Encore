<!-- C6 RowMenu (C-ROW-04): the ⋯ menu, inline directly under its row, not a popover. Arrow keys move between items,
  Escape closes it and gives focus back to ⋯. -->
<script lang="ts" module>
	import type { Component } from 'svelte';
	export interface RowMenuItem {
		label: string;
		icon: Component;
		onselect: () => void;
		danger?: boolean;
		disabled?: boolean;
		/** Drawn under a divider, apart from the song's own actions (R3-10). */
		apart?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import Lock from '../icons/Lock.svelte';

	interface Props {
		label: string;
		items: RowMenuItem[];
		note?: string;
		extra?: Snippet;
		/** Drawn after `extra`, so a context's own last item (Mine's Remove) stays last. */
		tail?: RowMenuItem[];
		onclose: () => void;
	}
	let { label, items, note, extra, tail = [], onclose }: Props = $props();

	let menu: HTMLElement;
	$effect(() => {
		menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
	});
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			onclose();
			return;
		}
		const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
		if (!step) return;
		e.preventDefault();
		const all = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
		const at = all.indexOf(document.activeElement as HTMLButtonElement);
		all[(at + step + all.length) % all.length]?.focus();
	}
</script>

<div class="menu" role="menu" aria-label={label} tabindex="-1" bind:this={menu} onkeydown={onkeydown}>
	{#if note}<p class="note"><Lock aria-hidden="true" /><span>{note}</span></p>{/if}
	{#snippet entry(item: RowMenuItem)}
		{#if item.apart}<hr />{/if}
		<button
			type="button"
			role="menuitem"
			class:danger={item.danger}
			disabled={item.disabled}
			onclick={() => {
				item.onselect();
				onclose();
			}}><item.icon aria-hidden="true" />{item.label}</button
		>
	{/snippet}
	{#each items as item (item.label)}{@render entry(item)}{/each}
	{#if extra}{@render extra()}{/if}
	{#each tail as item (item.label)}{@render entry(item)}{/each}
</div>

<style>
	.menu {
		display: grid;
		gap: var(--enc-space-3xs);
		margin: 0 0 var(--enc-space-2xs) var(--enc-size-avatar);
		padding: var(--enc-space-2xs);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-bezel);
		box-shadow: var(--enc-depth-toast);
	}
	.menu :global(button[role='menuitem']) {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-md);
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		text-align: left;
		cursor: pointer;
	}
	.menu :global(button[role='menuitem'] svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
	}
	.menu :global(button[role='menuitem']:hover),
	.menu :global(button[role='menuitem']:focus-visible) {
		background: var(--enc-color-surface-base);
	}
	.menu :global(button[role='menuitem']:disabled) {
		color: var(--enc-color-text-dim);
		cursor: not-allowed;
	}
	.menu :global(button[role='menuitem'].danger),
	.menu :global(button[role='menuitem'].danger svg) {
		color: var(--enc-color-status-error-text);
	}
	hr {
		width: 100%;
		margin: var(--enc-space-3xs) 0;
		border: 0;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.note {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: var(--enc-space-2xs) var(--enc-space-md);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.note :global(svg) {
		flex: none;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-accent-cheer);
	}
</style>
