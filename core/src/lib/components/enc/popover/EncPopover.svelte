<!-- ENC-NGF-004 popover menu (shell.md, the prototype's `.popat`, `.pop`, `.popscrim`): anchored to its trigger, the
  row's trailing ⋯. It opens below the ⋯, or above it when it would reach the mini-player (`.pop.up`), and is fixed to
  the viewport so no row clips it. A faint scrim closes it on a tap; Escape and Back close it too, the arrow keys move
  between its items, and focus returns to the ⋯. No pull-up sheet (NG-025). Items are the caller's
  `role="menuitem"` buttons; `data-danger` marks a destructive one. -->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { holdBack } from '../sheet/back-hold';

	interface Props {
		open: boolean;
		/** The ⋯ it hangs from; focus returns to it on close. */
		anchor: HTMLElement | null;
		/** The menu's name, e.g. "More for Waterloo". */
		label: string;
		onclose: () => void;
		children: Snippet;
	}
	let { open, anchor, label, onclose, children }: Props = $props();

	let menu = $state<HTMLElement | null>(null);
	let at = $state<{ top?: number; bottom?: number; right: number } | null>(null);

	/** Below the ⋯, or above it when the menu would reach the mini-player (or the screen's foot where there is none). */
	function place(): void {
		if (!anchor || !menu) return;
		const a = anchor.getBoundingClientRect();
		const gap = parseFloat(getComputedStyle(menu).getPropertyValue('--pop-gap')) || 0;
		const dock = document.querySelector('[data-region="nowbar"]')?.getBoundingClientRect().top;
		const floor = dock && dock > 0 ? dock : innerHeight;
		const right = document.documentElement.clientWidth - a.right;
		at =
			a.bottom + gap + menu.offsetHeight <= floor - gap
				? { top: a.bottom + gap, right }
				: { bottom: innerHeight - a.top + gap, right };
	}

	function items(): HTMLElement[] {
		return [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
	}

	function close(): void {
		onclose();
		anchor?.focus({ preventScroll: true });
	}

	$effect(() => {
		if (!open || !menu) return;
		place();
		// Once placed, it is visible and its first item can take focus.
		void tick().then(() => items()[0]?.focus({ preventScroll: true }));
		// AR-34: no history entry, so Back closes it in place; an info popover, so toasts stay (`sheet: false`).
		const release = holdBack(close, { sheet: false });
		const onEscape = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.preventDefault();
			close();
		};
		addEventListener('resize', place);
		addEventListener('keydown', onEscape);
		return () => {
			release();
			removeEventListener('resize', place);
			removeEventListener('keydown', onEscape);
			at = null;
		};
	});

	function onkeydown(e: KeyboardEvent): void {
		const list = items();
		const i = list.indexOf(document.activeElement as HTMLElement);
		const to =
			e.key === 'ArrowDown'
				? (i + 1) % list.length
				: e.key === 'ArrowUp'
					? (i - 1 + list.length) % list.length
					: e.key === 'Home'
						? 0
						: e.key === 'End'
							? list.length - 1
							: -1;
		if (to < 0 || !list.length) return;
		e.preventDefault();
		list[to]!.focus();
	}
</script>

{#if open}
	<!-- The scrim is a pointer target only: the keyboard closes with Escape. -->
	<div class="scrim" aria-hidden="true" onclick={close}></div>
	<div
		bind:this={menu}
		class="pop"
		class:up={at?.bottom !== undefined}
		role="menu"
		tabindex="-1"
		aria-label={label}
		style:top={at?.top !== undefined ? `${at.top}px` : undefined}
		style:bottom={at?.bottom !== undefined ? `${at.bottom}px` : undefined}
		style:right={at ? `${at.right}px` : undefined}
		style:visibility={at ? undefined : 'hidden'}
		onkeydown={onkeydown}
	>
		{@render children()}
	</div>
{/if}

<style>
	/* Over the dock (shell.css's 40), under a sheet (50). */
	.scrim,
	.pop {
		z-index: 45;
	}
	.scrim {
		position: fixed;
		inset: 0;
		background: var(--enc-color-popscrim);
	}
	.pop {
		--pop-gap: var(--enc-space-2xs);
		position: fixed;
		/* The prototype's `.pop` width. */
		min-width: 15rem;
		max-width: calc(100% - var(--enc-space-xl));
		padding: var(--enc-space-2xs) 0;
		background: var(--enc-color-surface-raised);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
		box-shadow: var(--enc-depth-toast);
	}
	.pop > :global([role='menuitem']) {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.pop > :global([role='menuitem'][aria-disabled='true']) {
		color: var(--enc-color-text-dim);
		cursor: default;
	}
	.pop > :global([role='menuitem'][data-danger]) {
		color: var(--enc-color-status-error-text);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.pop > :global([role='menuitem']:active) {
		background: var(--enc-color-surface-pressed);
	}
</style>
