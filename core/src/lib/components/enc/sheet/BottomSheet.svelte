<!-- C9's phone and tablet sheet (02 C9, C-SHT-01/04): bits-ui Dialog primitives (portal, focus trap, Escape,
  aria-modal) plus SheetDrag; no vaul. Closed, it is unmounted.
  With `snaps` (the drawer, C-DRW-02) its height is a snap of the screen and the drag moves its top edge. -->
<script lang="ts">
	import { Dialog } from '$lib/components/ui/primitives';
	import type { Snippet } from 'svelte';
	import { SheetDrag } from './useSheetDrag.svelte';

	interface Props {
		open: boolean;
		ref?: HTMLElement | null;
		size: 'auto' | 'half' | 'tall';
		/** Screen fractions to snap to, lowest first, e.g. [0.5, 0.88]. */
		snaps?: readonly number[];
		/** The current snap's index; bindable. */
		snap?: number;
		/** Px shown while a pull-up is under way (C-SHT-05), else null. Until it commits the sheet is an inert peek:
		 *  no dialog, no focus trap, no aria-modal (#2308 review). */
		reveal?: number | null;
		/** False when a pull-up has just opened it: it is already in place, so it does not rise. */
		rise?: boolean;
		/** Makes the grab a close button with this name. */
		grabLabel?: string;
		/** While true, Escape, the scrim and the drag do nothing (a Confirm that is working). */
		busy: boolean;
		onOpenAutoFocus: (e: Event) => void;
		onclose: () => void;
		children: Snippet;
		[attr: string]: unknown;
	}
	let {
		open = $bindable(),
		ref = $bindable(null),
		size,
		snaps,
		snap = $bindable(0),
		reveal = null,
		rise = true,
		grabLabel,
		busy,
		onOpenAutoFocus,
		onclose,
		children,
		style: callerStyle,
		...rest
	}: Props & { style?: string } = $props();

	const drag = new SheetDrag(() => !busy && onclose(), {
		snaps: () => snaps ?? [],
		index: () => snap,
		onsettle: (i) => (snap = i)
	});
	const behavior = $derived(busy ? 'ignore' : 'close');
	// A toast over the sheet (S-05 §3: Undo above the drawer, H-05) is tapped, not an outside tap that closes it.
	function keepForToast(e: PointerEvent): void {
		if ((e.target as Element | null)?.closest?.('[data-sonner-toaster]')) e.preventDefault();
	}
	const dragStyle = $derived(
		reveal !== null
			? `height: ${reveal}px`
			: snaps
				? `height: calc(${snaps[snap]} * 100dvh - ${drag.offset}px)`
				: drag.offset
					? `transform: translateY(${drag.offset}px)`
					: ''
	);
	// A caller's style is kept, and the drag's wins over it (the #2298 order).
	const style = $derived([callerStyle, dragStyle].filter(Boolean).join('; ') || undefined);
</script>

{#snippet grab()}
	<span class="handle"></span>
{/snippet}

{#if reveal !== null && !open}
	<div class="enc-scrim" data-pulled aria-hidden="true"></div>
	<div class="enc-sheet" data-sheet={size} data-pulled data-dragging data-peek aria-hidden="true" inert style={style}>
		<div class="grab">{@render grab()}</div>
		{@render children()}
	</div>
{/if}

<Dialog.Root bind:open={open} onOpenChange={(o) => !o && onclose()}>
	<Dialog.Portal>
		<Dialog.Overlay data-pulled={rise ? undefined : ''} class="enc-scrim" />
		<Dialog.Content
			bind:ref={ref}
			data-sheet={size}
			data-snaps={snaps ? '' : undefined}
			data-region="sheet"
			data-dragging={drag.dragging ? '' : undefined}
			data-pulled={rise ? undefined : ''}
			class="enc-sheet"
			style={style}
			escapeKeydownBehavior={behavior}
			interactOutsideBehavior={behavior}
			onInteractOutside={keepForToast}
			onOpenAutoFocus={onOpenAutoFocus}
			{...rest}
		>
			{#if grabLabel}
				<!-- No Tab stop (S-06 focus order): × already closes from the keyboard; a reader finds it by name. -->
				<button
					type="button"
					class="grab"
					tabindex="-1"
					aria-label={grabLabel}
					onclick={() => !drag.consumeDrag() && !busy && onclose()}
					onpointerdown={drag.down}
					onpointermove={drag.move}
					onpointerup={drag.up}
					onpointercancel={drag.up}>{@render grab()}</button
				>
			{:else}
				<div
					class="grab"
					aria-hidden="true"
					onpointerdown={drag.down}
					onpointermove={drag.move}
					onpointerup={drag.up}
					onpointercancel={drag.up}
				>
					{@render grab()}
				</div>
			{/if}
			{@render children()}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	:global(.enc-scrim) {
		position: fixed;
		inset: 0;
		z-index: 50;
		background: var(--enc-color-surface-scrim);
		animation: enc-fade var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	/* A sheet over a sheet (Room over the Now drawer) dims the page once: the lower scrim yields, and the upper one is
	   already at full strength, so nothing fades. */
	:global(.enc-scrim:has(~ .enc-scrim)) {
		background: transparent;
	}
	:global(.enc-scrim ~ .enc-scrim) {
		animation: none;
	}
	:global(.enc-sheet) {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 50;
		display: flex;
		flex-direction: column;
		max-height: 94dvh;
		margin-inline: auto;
		background: var(--enc-color-surface-base);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-sheet) var(--enc-radius-sheet) 0 0;
		box-shadow: var(--enc-depth-sheet);
		animation: enc-rise var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
		touch-action: pan-y;
	}
	/* Half fits its content, with no floor, up to 90 % of the viewport; past that its body scrolls (DL-BLD-75, #3738). */
	:global(.enc-sheet[data-sheet='half']) {
		max-height: 90dvh;
	}
	:global(.enc-sheet[data-sheet='tall']) {
		height: 92dvh;
	}
	/* A pull-up already shows the sheet under the finger, so neither the peek nor the sheet it becomes rises,
	   and the peek's scrim does not fade in again either. */
	:global(.enc-sheet[data-pulled]),
	:global(.enc-scrim[data-pulled]) {
		animation: none;
	}
	/* Follows the finger 1:1; the spring back or the move to a snap on release is the one ui-length move. */
	:global(.enc-sheet:not([data-dragging])) {
		transition:
			transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			height var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	/* Off the screen's edges, the sheet's sides take the top's line too. */
	@media (width >= 37.5em) {
		:global(.enc-sheet) {
			width: calc(var(--enc-size-phone) * 1.6);
			border-inline: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		}
	}
	.grab {
		display: grid;
		place-items: center;
		width: 100%;
		min-height: var(--enc-size-tap-min);
		flex: none;
		padding: 0;
		border: 0;
		background: transparent;
		touch-action: none;
	}
	.handle {
		width: var(--enc-size-grab);
		height: var(--enc-space-2xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-border-strong);
	}
	@keyframes -global-enc-rise {
		from {
			transform: translateY(100%);
		}
	}
	@keyframes -global-enc-fade {
		from {
			opacity: 0;
		}
	}
</style>
