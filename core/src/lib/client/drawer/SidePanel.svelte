<!-- C1b wide (02 C1b, WIDE.md decision 4, ENC-WIDE-002): the drawer as a side panel on the right, one phone wide. The
  drawer's own parts, passed in by the layout: the song card, The line and the Room row. No scrim and no inert page:
  the page beside it stays usable, and the panel stays open as you move between places. No title of its own (the song
  is its heading); × sits in a slim band above it. Esc closes it unless a dialog is open over it, and focus goes back
  to what opened it. A modal dialog over it makes it inert until the dialog closes. Opening it pushes no history entry (AR-33): the layout opens it from `layout.panelOpen`. -->
<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import { t } from '$lib/copy';
	import { followYourRow } from './line';
	import { Button } from '$lib/components/ui/button';
	import { escapeCloses } from '$lib/components/ui/escape';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import type { DrawerPart } from './snaps';

	interface Props {
		open: boolean;
		/** `deck`: G-23 On deck in the parts' place (DL-BLD-205), only while it has a turn to show. */
		at: DrawerPart;
		onclose: () => void;
		card: Snippet;
		/** Unset on the wide canvas, whose Line pane holds the line (ENC-NGW-001). */
		line?: Snippet;
		room?: Snippet;
		deck?: Snippet;
	}
	let { open, at, onclose, card, line, room, deck }: Props = $props();

	let heading = $state<HTMLElement | null>(null);
	let linePart = $state<HTMLElement | null>(null);
	let body = $state<HTMLElement | null>(null);
	let panel = $state<HTMLElement | null>(null);
	let opener: HTMLElement | null = null;
	let finding = $state(false);
	// A modal dialog over the panel (Room, a song, a confirm) makes it inert, so neither a pointer nor a screen reader
	// reaches it (H-05-AT-13). A modal open sets `pointer-events: none` on the body; watch that one attribute only.
	// The dialog hands focus back to its opener in the panel before the panel is live again, so focus lands nowhere;
	// the panel then puts it on the control that had it last.
	let covered = $state(false);
	let last: HTMLElement | null = null;
	$effect(() => {
		if (!open) return;
		const check = () => {
			const modal = document.body.style.pointerEvents === 'none';
			const inside = !!panel?.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]');
			const was = covered;
			covered = modal && !inside;
			if (was && !covered)
				void tick().then(() => {
					const lost = document.activeElement === document.body || !document.activeElement;
					if (lost && last?.isConnected) last.focus({ preventScroll: true });
				});
		};
		untrack(check);
		const watch = new MutationObserver(check);
		watch.observe(document.body, { attributes: true, attributeFilter: ['style'] });
		return () => {
			watch.disconnect();
			covered = false;
		};
	});

	// Opened: focus on its heading, or the line's when it opened at the line (as the drawer does, G-18 §6), and then
	// your row in view, as the drawer's.
	// Already open as the page arrives (/turn's own panel as G-23 shows): the page's heading keeps focus (#5150).
	let arriving = untrack(() => open);
	$effect(() => {
		if (!open) return void (arriving = false);
		if (arriving) return void (arriving = false);
		opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		void tick().then(() => {
			const lineHeading = at === 'line' ? linePart?.querySelector<HTMLElement>('h2, h3') : null;
			const sign = at === 'deck' ? body?.querySelector<HTMLElement>('h1') : null;
			(sign ?? lineHeading ?? heading)?.focus({ preventScroll: true });
			finding = !!lineHeading;
		});
		return () => {
			finding = false;
			// Closed: back to what opened it, if it is still there.
			if (opener?.isConnected) opener.focus({ preventScroll: true });
		};
	});
	$effect(() => {
		if (finding && body && linePart) return followYourRow(body, linePart, () => (finding = false));
	});
</script>

{#if open}
	<aside
		class="panel"
		aria-label={t.drawer.label}
		data-drawer={at}
		data-region="side-panel"
		inert={covered}
		bind:this={panel}
		{@attach escapeCloses(onclose)}
		onfocusin={(e) => (last = e.target instanceof HTMLElement ? e.target : null)}
	>
		<div class="band">
			<h2 class="vh" tabindex="-1" bind:this={heading}>{t.drawer.nowPlayingVh}</h2>
			<Button variant="secondary" size="icon" aria-label={t.drawer.closePanel} onclick={onclose}>
				<Close aria-hidden="true" />
			</Button>
		</div>
		<div class="body" bind:this={body}>
			{#if at === 'deck' && deck}
				{@render deck()}
			{:else}
				{@render card()}
				{#if line}<div bind:this={linePart} data-part="line">{@render line()}</div>{/if}
				{#if room}{@render room()}{/if}
			{/if}
		</div>
	</aside>
{/if}

<style>
	.panel {
		position: fixed;
		inset-block: 0;
		right: 0;
		z-index: 45;
		width: var(--enc-size-panel);
		display: flex;
		flex-direction: column;
		background: var(--enc-color-surface-base);
		border-left: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		animation: panel-in var(--enc-motion-duration-ui) var(--enc-motion-easing-out) both;
	}
	@keyframes panel-in {
		from {
			opacity: 0;
			transform: translateX(var(--enc-space-xl));
		}
	}
	/* The slim band: × alone, at the end, a round icon button (app.css `.panel>.pclose`, `.ibtn`). */
	.band {
		display: flex;
		justify-content: flex-end;
		padding: var(--enc-space-xs) var(--enc-space-sm) 0;
	}
	.band :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.body {
		display: grid;
		align-content: start;
		/* As the drawer's body (app.css DRAWER-V2 `.dbody`). */
		gap: var(--enc-space-lg);
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 var(--enc-space-base) var(--enc-space-base);
	}
</style>
