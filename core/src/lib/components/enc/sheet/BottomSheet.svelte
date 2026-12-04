<!-- C9's phone and tablet sheet (02 C9, C-SHT-01/04): bits-ui Dialog primitives (portal, focus trap, Escape,
  aria-modal) plus SheetDrag; no vaul. Closed, it is unmounted. Its own data-ui="enc": the portal leaves the page's. -->
<script lang="ts">
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import { SheetDrag } from './useSheetDrag.svelte';

	interface Props {
		open: boolean;
		ref?: HTMLElement | null;
		size: 'auto' | 'half' | 'tall';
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
		busy,
		onOpenAutoFocus,
		onclose,
		children,
		...rest
	}: Props = $props();

	const drag = new SheetDrag(() => !busy && onclose());
	const behavior = $derived(busy ? 'ignore' : 'close');
</script>

<Dialog.Root bind:open={open} onOpenChange={(o) => !o && onclose()}>
	<Dialog.Portal>
		<Dialog.Overlay data-ui="enc" class="enc-scrim" />
		<Dialog.Content
			bind:ref={ref}
			data-ui="enc"
			data-sheet={size}
			data-region="sheet"
			data-dragging={drag.dragging ? '' : undefined}
			class="enc-sheet"
			style={drag.offset ? `transform: translateY(${drag.offset}px)` : undefined}
			escapeKeydownBehavior={behavior}
			interactOutsideBehavior={behavior}
			onOpenAutoFocus={onOpenAutoFocus}
			{...rest}
		>
			<div
				class="grab"
				aria-hidden="true"
				onpointerdown={drag.down}
				onpointermove={drag.move}
				onpointerup={drag.up}
				onpointercancel={drag.up}
			>
				<span class="handle"></span>
			</div>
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
	:global(.enc-sheet[data-sheet='half']) {
		height: 50dvh;
	}
	:global(.enc-sheet[data-sheet='tall']) {
		height: 92dvh;
	}
	/* Follows the finger 1:1; the spring back on release is the one ui-length move. */
	:global(.enc-sheet:not([data-dragging])) {
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@media (width > 37.5em) {
		:global(.enc-sheet) {
			width: calc(var(--enc-size-phone) * 1.6);
		}
	}
	.grab {
		display: grid;
		place-items: center;
		min-height: var(--enc-size-tap-min);
		flex: none;
		touch-action: none;
	}
	.handle {
		width: var(--enc-size-grab);
		height: var(--enc-border-tube-pressed);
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
