<!-- ENC-NGF-004 EncPopover (shell.md §2, §4; rules.md NG-060 §2): the ⋯'s menu, anchored to it. Below the ⋯, or above it
  when it would reach the mini-player (`.pop.up`). In the top layer, so nothing clips it and it sits over the mini-player;
  the layer is its transparent scrim (`.popscrim`), and a tap on it closes the menu. RowMenu brings the items and the
  keys: the arrows move, Escape closes. Focus goes back to the ⋯ however it closes (shell.md §6). -->
<script lang="ts">
	import RowMenu, { type RowMenuItem } from '../line-row/RowMenu.svelte';
	import { cssPx, place, type Placement } from './place';

	interface Props {
		label: string;
		items: RowMenuItem[];
		/** The ⋯ that opened it: the menu's anchor, and where focus returns. */
		opener: HTMLElement;
		onclose: () => void;
	}
	let { label, items, opener, onclose }: Props = $props();

	let layer: HTMLDivElement;
	let box: HTMLDivElement;
	let at = $state<Placement | null>(null);

	/** The menu's whole height, its border included: what it would take uncapped. */
	function menuHeight(): number {
		const m = box.querySelector<HTMLElement>('.menu');
		return m ? m.scrollHeight + m.offsetHeight - m.clientHeight : box.offsetHeight;
	}

	$effect(() => {
		layer.showPopover();
		const measure = () => {
			const root = getComputedStyle(document.documentElement);
			const rem = parseFloat(root.fontSize);
			at = place(
				opener.getBoundingClientRect(),
				// Its whole height, not the capped one: a menu cut to one side's room may fit the other.
				menuHeight(),
				{ width: document.documentElement.clientWidth, height: innerHeight },
				cssPx(root.getPropertyValue('--dock-h'), rem),
				cssPx(getComputedStyle(box).getPropertyValue('--gap'), rem)
			);
		};
		measure();
		// The page under can still scroll or turn, or the ⋯'s row still be sliding (a swipe row's peek, eased back): the
		// menu stays on its ⋯.
		addEventListener('resize', measure);
		addEventListener('scroll', measure, { capture: true, passive: true });
		addEventListener('transitionend', measure, { capture: true });
		return () => {
			removeEventListener('resize', measure);
			removeEventListener('scroll', measure, { capture: true });
			removeEventListener('transitionend', measure, { capture: true });
		};
	});

	// Hidden first, then the ⋯ focused: a popover removed while showing hands focus back to what had it when it opened
	// (its own first item, by then gone), which would leave focus on the page.
	// Once: a tap on the scrim is also RowMenu's tap outside.
	let closed = false;
	function close(): void {
		if (closed) return;
		closed = true;
		layer.hidePopover();
		opener.focus();
		onclose();
	}
</script>

<!-- The scrim takes no keys: Escape is the menu's own (RowMenu). -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<!-- Focus leaving the menu (Tab out, past the end of the page too) closes it, so it never stays open over the page. -->
<div
	class="layer"
	popover="manual"
	data-popover
	bind:this={layer}
	onclick={(e) => e.target === layer && close()}
	onfocusout={(e) => !layer.contains(e.relatedTarget as Node | null) && close()}
>
	<div
		class="pop"
		class:up={at?.up}
		bind:this={box}
		style:top={at && !at.up ? `${at.y}px` : undefined}
		style:bottom={at?.up ? `${at.y}px` : undefined}
		style:right={at ? `${at.right}px` : undefined}
		style:max-height={at ? `${at.max}px` : undefined}
	>
		<RowMenu label={label} items={items} onclose={close} />
	</div>
</div>

<style>
	/* The whole screen, clear: a tap anywhere outside the menu lands here (`.popscrim`). */
	/* `display` over the popover's own `none`: RowMenu focuses its first item as it mounts, before the layer is shown. */
	.layer {
		display: block;
		position: fixed;
		inset: 0;
		width: auto;
		height: auto;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		overflow: visible;
	}
	.pop {
		--gap: var(--enc-space-xs);
		position: fixed;
		min-width: 15rem;
		max-width: calc(100vw - var(--enc-space-xl));
	}
	/* The prototype's `.pop`: raised, the hairline edge, the toast's depth (RowMenu draws the edge and the depth). */
	/* The menu itself scrolls within its side's room, so its edge and depth stay whole. */
	.pop :global(.menu) {
		max-height: inherit;
		overflow-y: auto;
		margin: 0;
		background: var(--enc-color-surface-raised);
	}
</style>
