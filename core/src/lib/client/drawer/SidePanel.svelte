<!-- C1b wide (02 C1b, WIDE.md decision 4, ENC-WIDE-002): the drawer as a side panel on the right, one phone wide. The
  drawer's own parts, passed in by the layout: the song card, The line and the Room row. No scrim and no inert page:
  the page beside it stays usable, and the panel stays open as you move between places. No title of its own (the song
  is its heading); × sits in a slim band above it. Esc closes it unless a dialog is open over it, and focus goes back
  to what opened it. Opening it pushes no history entry (AR-33): the layout opens it from `layout.panelOpen`. -->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { t } from '$lib/copy';
	import { followYourRow } from './line';
	import { Button } from '$lib/components/ui/button';
	import Close from '$lib/components/enc/icons/Close.svelte';

	interface Props {
		open: boolean;
		at: 'song' | 'line';
		onclose: () => void;
		card: Snippet;
		line: Snippet;
		room?: Snippet;
	}
	let { open, at, onclose, card, line, room }: Props = $props();

	let heading = $state<HTMLElement | null>(null);
	let linePart = $state<HTMLElement | null>(null);
	let body = $state<HTMLElement | null>(null);
	let opener: HTMLElement | null = null;
	let finding = $state(false);

	// Opened: focus on its heading, or the line's when it opened at the line (as the drawer does, G-18 §6), and then
	// your row in view, as the drawer's.
	$effect(() => {
		if (!open) return;
		opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		void tick().then(() => {
			const lineHeading = at === 'line' ? linePart?.querySelector<HTMLElement>('h2, h3') : null;
			(lineHeading ?? heading)?.focus({ preventScroll: true });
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

	function onkeydown(e: KeyboardEvent): void {
		if (!open || e.key !== 'Escape' || e.defaultPrevented) return;
		// A dialog over the panel (a song, a confirm) takes Esc itself.
		if (document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]')) return;
		e.preventDefault();
		onclose();
	}
</script>

<svelte:window onkeydown={onkeydown} />

{#if open}
	<aside class="panel" aria-label={t.drawer.label} data-drawer={at} data-region="side-panel">
		<div class="band">
			<h2 class="vh" tabindex="-1" bind:this={heading}>{t.drawer.nowPlayingVh}</h2>
			<Button variant="secondary" size="icon" aria-label={t.drawer.closePanel} onclick={onclose}>
				<Close aria-hidden="true" />
			</Button>
		</div>
		<div class="body" bind:this={body}>
			{@render card()}
			<div bind:this={linePart} data-part="line">{@render line()}</div>
			{#if room}{@render room()}{/if}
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
