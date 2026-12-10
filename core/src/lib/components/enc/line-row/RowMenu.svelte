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
		/** Why a disabled item is off ("Needs 3 ready songs"): a second line inside it, shown only while disabled. */
		reason?: string;
		/** Drawn under a divider, apart from the song's own actions (R3-10). */
		apart?: boolean;
		/** The item's action as `data-act` (the prototype's own name for it), where a test picks an item by what it does. */
		act?: string;
	}
</script>

<script lang="ts">
	import Lock from '../icons/Lock.svelte';

	interface Props {
		label: string;
		items: RowMenuItem[];
		note?: string;
		/** One line under the items, for what holds them all ("Changes wait until you're back."). */
		foot?: string;
		onclose: () => void;
	}
	let { label, items, note, foot, onclose }: Props = $props();

	let menu: HTMLElement;
	// Focus starts on the first enabled item that is not a danger one, so Enter, Enter never removes. With none, the
	// menu itself takes focus and the arrow keys reach the items.
	$effect(() => {
		(menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled):not(.danger)') ?? menu).focus();
	});
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			// Only the menu closes, not the drawer or sheet it is in (G-21 §6).
			e.preventDefault();
			e.stopPropagation();
			onclose();
			return;
		}
		const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
		if (!step) return;
		e.preventDefault();
		const all = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
		const at = all.indexOf(document.activeElement as HTMLButtonElement);
		// From the menu itself (no item has focus yet), Down takes the first item and Up the last.
		const next = at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length;
		all[next]?.focus();
	}
</script>

<div class="menu" role="menu" aria-label={label} tabindex="-1" bind:this={menu} onkeydown={onkeydown}>
	{#if note}<p class="note"><Lock aria-hidden="true" /><span>{note}</span></p>{/if}
	{#each items as item, i (item.label)}
		<!-- H-07 §5: the divider sits only between groups, never above a lone item. -->
		{#if item.apart && i > 0}<hr />{/if}
		<button
			type="button"
			role="menuitem"
			class:danger={item.danger}
			disabled={item.disabled}
			data-act={item.act}
			onclick={() => {
				item.onselect();
				onclose();
			}}
		>
			<item.icon aria-hidden="true" />
			{#if item.disabled && item.reason}
				<!-- Inside the item, so a screen reader reads why with its name. -->
				<span class="text"><span>{item.label}</span><span class="why">{item.reason}</span></span>
			{:else}{item.label}{/if}
		</button>
	{/each}
	{#if foot}<p class="note foot">{foot}</p>{/if}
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
	/* Inset to the items' text, as the prototype's `.msep`. */
	hr {
		margin: var(--enc-space-3xs) var(--enc-space-md);
		border: 0;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* A disabled item's reason, on its own line under the label. */
	.text {
		display: grid;
		padding-block: var(--enc-space-2xs);
	}
	.why {
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-regular);
		color: var(--enc-color-text-secondary);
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
