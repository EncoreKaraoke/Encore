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
	/** The open menu that has an `opener`: opening another closes it (G-21 §4, one at a time). */
	let shut: (() => void) | null = null;
</script>

<script lang="ts">
	import Lock from '../icons/Lock.svelte';

	interface Props {
		label: string;
		items: RowMenuItem[];
		note?: string;
		/** One line under the items, for what holds them all ("Changes wait until you're back."). */
		foot?: string;
		/** `away`: closed by a tap outside, focus leaving, or another menu opening, so focus isn't taken back. */
		onclose: (away?: boolean) => void;
		/** The button that opens it. Given, the menu is one of a list's (G-21 §4, §6): opening it closes any other,
		 *  and a tap outside or focus leaving closes it; the opener's own tap is left to toggle it. */
		opener?: HTMLElement;
	}
	let { label, items, note, foot, onclose, opener }: Props = $props();

	let menu: HTMLElement;
	const outside = (n: EventTarget | null) => !(n instanceof Node) || !(menu.contains(n) || opener?.contains(n));
	// A press closes on its click, not on the way down: the menu is inline, so closing first would move the rows under
	// the pointer and the tap would miss another row's ⋯.
	let pressing = false;
	$effect(() => {
		if (!opener) return;
		const mine = () => onclose(true);
		shut?.();
		shut = mine;
		const down = () => (pressing = true);
		const up = () => (pressing = false);
		const click = (e: MouseEvent) => outside(e.target) && onclose(true);
		document.addEventListener('pointerdown', down, true);
		document.addEventListener('pointerup', up, true);
		// A press the browser takes over (a scroll on touch) ends in pointercancel, not pointerup (the #5007 review).
		document.addEventListener('pointercancel', up, true);
		document.addEventListener('click', click, true);
		return () => {
			document.removeEventListener('pointerdown', down, true);
			document.removeEventListener('pointerup', up, true);
			document.removeEventListener('pointercancel', up, true);
			document.removeEventListener('click', click, true);
			if (shut === mine) shut = null;
		};
	});
	function onfocusout(e: FocusEvent) {
		// Tab out of the menu (to anywhere but its own ⋯) closes it; focus that goes nowhere (a redraw) doesn't.
		if (opener && !pressing && e.relatedTarget && outside(e.relatedTarget)) onclose(true);
	}
	// Focus starts on the first enabled item that is not a danger one, so Enter, Enter never removes. With none, the
	// menu itself takes focus and the arrow keys reach the items.
	$effect(() => {
		(
			menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"]):not(.danger)') ?? menu
		).focus();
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
		if (!step && e.key !== 'Home' && e.key !== 'End') return;
		e.preventDefault();
		// G-21 §6: a disabled item is aria-disabled, so the arrows reach it and it reads why it is off.
		const all = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
		const at = all.indexOf(document.activeElement as HTMLButtonElement);
		// From the menu itself (no item has focus yet), Down takes the first item and Up the last.
		const next =
			e.key === 'Home'
				? 0
				: e.key === 'End'
					? all.length - 1
					: at < 0
						? step > 0
							? 0
							: all.length - 1
						: (at + step + all.length) % all.length;
		all[next]?.focus();
	}
</script>

<div
	class="menu"
	role="menu"
	aria-label={label}
	tabindex="-1"
	bind:this={menu}
	onkeydown={onkeydown}
	onfocusout={onfocusout}
>
	{#if note}<p class="note"><Lock aria-hidden="true" /><span>{note}</span></p>{/if}
	{#each items as item, i (item.label)}
		<!-- H-07 §5: the divider sits only between groups, never above a lone item. -->
		{#if item.apart && i > 0}<hr />{/if}
		<button
			type="button"
			role="menuitem"
			class:danger={item.danger}
			aria-disabled={item.disabled || undefined}
			data-act={item.act}
			onclick={() => {
				if (item.disabled) return;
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
		/* The prototype's `.menu` rises in (#5139); never under reduced motion. */
		animation: rise var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(var(--enc-space-base));
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.menu {
			animation: none;
		}
	}
	:global(html[data-motion='reduce']) .menu {
		animation: none;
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
	.menu :global(button[role='menuitem']:not([aria-disabled='true']):hover),
	.menu :global(button[role='menuitem']:focus-visible) {
		background: var(--enc-color-surface-base);
	}
	.menu :global(button[role='menuitem'][aria-disabled='true']) {
		color: var(--enc-color-text-dim);
		cursor: not-allowed;
	}
	.menu :global(button[role='menuitem'].danger) {
		color: var(--enc-color-status-error-text);
	}
	/* The prototype's `.menu .danger svg`: the icon in error.fg, the words in error.text (#5139). */
	.menu :global(button[role='menuitem'].danger svg) {
		color: var(--enc-color-status-error-fg);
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
