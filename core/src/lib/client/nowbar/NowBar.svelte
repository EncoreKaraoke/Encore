<!-- C1 NowBar (02 C1, C-NOW-02, C-NOW-03): the pill over the tab bar on phone and tablet; wide, the same two are the
  docked strip and the rail (ENC-WIDE-001, by CSS in each). It publishes its height as --dock-h (the rail is fixed, so
  it adds none) and hides while an on-screen keyboard is up; wide, only the strip hides and the rail stays. -->
<script lang="ts">
	import { layout } from '$lib/client/layout.svelte';
	import TabBar, { type TabBarProps } from '$lib/client/nav/TabBar.svelte';
	import NowPill, { type NowPillProps } from './NowPill.svelte';
	import WideBand from '$lib/client/wide/WideBand.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';

	type Props = {
		tab: TabBarProps['current'];
		/** shortcut: the (client) layout mounts the bar with the tab bar only (G-19) until G-18 wires the pill from the
		 *  store and passes it here. */
		pill?: NowPillProps;
		/** Writes --dock-h. One bar per page does; the gallery's other states don't. */
		dock?: boolean;
		/** Only fields inside this raise the keyboard; unset, any field on the page does. The gallery sets it. */
		fieldsIn?: HTMLElement;
		/** The party's name, for the rail's brand line. */
		party?: string;
		/** No pill yet, but one is coming (the snapshot hasn't landed): its place is held, so it shifts nothing (#2835). */
		waiting?: boolean;
		/** The tab bar (or the rail). The wide canvas has none: its top band leads (ENC-NGW-001). */
		tabs?: boolean;
		/** The canvas's band at rest (ENC-NGW-003) in the pill's place. */
		band?: boolean;
	};
	let { tab, pill, dock = true, fieldsIn, party = '', waiting = false, tabs = true, band = false }: Props = $props();

	let bar: HTMLDivElement | undefined = $state();
	let focused = $state(false);
	let squeezed = $state(false);
	// C-NOW-03: an on-screen keyboard is plausible on a coarse pointer or the phone layout; a mouse on wide hides nothing.
	// Only the bar that owns --dock-h follows the keyboard; the gallery's other states hold still.
	const keyboardUp = $derived(
		dock && (focused || squeezed) && (layout.pointer === 'coarse' || layout.size === 'phone')
	);
	// G-19 §6 (#4963): wide, the rail is first in DOM order, so the keyboard reaches it before the strip; it's fixed
	// there, and the strip keeps its place by `order`.
	// The tab bar is a rail only in the layout's dock (TabBar's wide rule); a gallery's bar keeps it under the pill.
	const railFirst = $derived(dock && layout.size === 'wide' && !!bar?.closest('[data-region="nowbar"]'));

	const FIELD = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
	const isField = (el: EventTarget | null) =>
		el instanceof Element && el.matches(FIELD) && (!fieldsIn || fieldsIn.contains(el));

	$effect(() => {
		// After the event: removing a focused element fires focusout inside Svelte's own DOM update, where a state write
		// throws `state_unsafe_mutation` (#2808: Ask leaving the checklist as the checks change).
		const set = (el: EventTarget | null) => queueMicrotask(() => (focused = isField(el)));
		const onIn = (e: FocusEvent) => set(e.target);
		const onOut = (e: FocusEvent) => set(e.relatedTarget);
		// A page mounts before its layout, so a field it focuses on arrival (G-06) is focused before these listen.
		focused = isField(document.activeElement);
		document.addEventListener('focusin', onIn);
		document.addEventListener('focusout', onOut);
		const vv = window.visualViewport;
		let full = vv?.height ?? 0;
		let width = vv?.width ?? 0;
		const onResize = () => {
			if (!vv) return;
			// A rotation changes the width; a keyboard only takes height. Rotating starts the remembered height over.
			if (vv.width !== width) [width, full] = [vv.width, vv.height];
			full = Math.max(full, vv.height);
			squeezed = full - vv.height > 120;
		};
		vv?.addEventListener('resize', onResize);
		return () => {
			document.removeEventListener('focusin', onIn);
			document.removeEventListener('focusout', onOut);
			vv?.removeEventListener('resize', onResize);
		};
	});

	// C-NOW-02: one ResizeObserver writes the measured height, 0rem while hidden, and the tab row's as --tabs-h.
	// AdminShell is the other writer of --dock-h, and the two never share a page.
	$effect(() => {
		if (!dock || !bar) return;
		const el = bar;
		const hidden = keyboardUp;
		layout.keyboardUp = hidden;
		const root = document.documentElement;
		const publish = () => {
			const rem = parseFloat(getComputedStyle(root).fontSize) || 16;
			const box = el.getBoundingClientRect();
			const h = hidden ? 0 : box.height / rem;
			root.style.setProperty('--dock-h', `${Number(h.toFixed(3))}rem`);
			// #5615: the tab row and the inset under it, which the Singing overlay stops above. Wide, the rail is beside
			// the page (it takes no height).
			const nav = el.querySelector('nav');
			const tabs = hidden || !nav || railFirst ? 0 : (box.bottom - nav.getBoundingClientRect().top) / rem;
			root.style.setProperty('--tabs-h', `${Number(tabs.toFixed(3))}rem`);
		};
		const ro = new ResizeObserver(publish);
		ro.observe(el);
		publish();
		return () => {
			ro.disconnect();
			root.style.removeProperty('--dock-h');
			root.style.removeProperty('--tabs-h');
			layout.keyboardUp = false;
		};
	});
</script>

<div
	class="nb"
	class:kb={keyboardUp}
	class:railfirst={railFirst}
	bind:this={bar}
	data-dock={dock || undefined}
	data-keyboard={keyboardUp || undefined}
>
	<!-- #5495: the tabs stay while you sing; the pill is then the singer's mini-bar. -->
	{#if tabs && railFirst}<TabBar current={tab} party={party} />{/if}
	{#if pill && band}<WideBand p={pill} />{:else if pill}<NowPill {...pill} />{:else if waiting}<div
			class="nbwait"
			aria-hidden="true"
		>
			<div class="box"><Skeleton /><Skeleton variant="line-short" /></div>
		</div>{/if}
	{#if tabs && !railFirst}<TabBar current={tab} party={party} />{/if}
</div>

<style>
	.nb {
		display: flex;
		flex-direction: column;
		transition:
			opacity var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	/* The app's one home-indicator inset, under the bar's bottom row and inside the measured box, so it reaches
	   every column through --dock-h (ARCHITECTURE.md: a second env() term doubles the gap). */
	.nb::after {
		content: '';
		flex: none;
		height: env(safe-area-inset-bottom, 0px);
		background: var(--enc-color-surface-bar);
	}
	.nb.railfirst > :global(.nbpill),
	.nb.railfirst > .nbwait {
		order: -1;
	}
	/* The pill's box at rest (NowPill's `.nbpill` and `.pill` paddings, borders and its one-row content), with S-04's
	   two lines while the snapshot loads (G-18 §5, DL-BLD-192). */
	.nbwait {
		flex: none;
		padding: var(--enc-space-md) var(--enc-space-sm) var(--enc-space-xs);
	}
	.nbwait .box {
		display: grid;
		align-content: center;
		gap: var(--enc-space-xs);
		height: calc(
			var(--enc-size-tap-min) * 0.7 + var(--enc-space-sm) + var(--enc-size-tap) + 2 * var(--enc-border-hairline)
		);
		padding: calc(var(--enc-size-tap-min) * 0.7) var(--enc-space-md) var(--enc-space-sm);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-bar);
	}
	@media (width >= 37.5em) {
		.nbwait {
			width: min(100%, calc(var(--enc-size-phone) * 1.6));
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.nbwait {
			display: none;
		}
		/* The wide canvas's band is in the grid's flow, so its place is held as the docked strip's one row (NowPill's
		   `.pill` there): the centre above it shifts nothing as the snapshot lands (#2728). */
		:global(.enc-canvas) .nbwait {
			display: block;
			width: auto;
			margin: 0;
			padding: 0;
		}
		:global(.enc-canvas) .nbwait .box {
			height: calc(2 * var(--enc-space-sm) + var(--enc-size-tap) + var(--enc-border-hairline));
			padding: var(--enc-space-sm) max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			border: 0;
			border-top: var(--enc-border-hairline) solid var(--enc-color-border-strong);
			border-radius: 0;
		}
	}
	/* Keyboard up: slide down and fade on `tap`, take no space; back on `ui` (02 C1). */
	.nb.kb {
		position: absolute;
		inset-inline: 0;
		bottom: 0;
		opacity: 0;
		transform: translateY(var(--enc-space-xl));
		visibility: hidden;
		pointer-events: none;
		transition:
			opacity var(--enc-motion-duration-tap) var(--enc-motion-easing-in),
			transform var(--enc-motion-duration-tap) var(--enc-motion-easing-in),
			visibility 0s linear var(--enc-motion-duration-tap);
	}
	/* Wide with touch: only the strip hides; the rail takes no height, so it stays (C-NOW-03). */
	@media (width >= 64em) {
		:global([data-region='nowbar']) .nb.kb {
			position: static;
			opacity: 1;
			transform: none;
			visibility: visible;
			pointer-events: auto;
			transition: none;
		}
		:global([data-region='nowbar']) .nb.kb > :global(:is(.nbpill, .band)) {
			display: none;
		}
	}
</style>
