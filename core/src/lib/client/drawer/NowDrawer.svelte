<!-- C1b the drawer (02 C1b, C-DRW-01/02/04/06) on phone and tablet: BottomSheet (C9) snapping to 50 % and 88 % of the
  screen, dragged by the handle, never by the line, which scrolls. Its parts are the song card (C1c), The line and
  the room row (C1f), passed in by the screen. A PullUp from the Now bar's pill shows it under the finger (C-SHT-05).
  Wide, the layout shows `SidePanel` with the same parts instead (ENC-WIDE-002). At `deck` it shows G-23 On deck, the
  subpage Get ready opens, in their place (DL-BLD-205). -->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { SNAPS, snapFor, type DrawerPart } from './snaps';
	import { followYourRow } from './line';
	import BottomSheet from '$lib/components/enc/sheet/BottomSheet.svelte';
	import { noteOpener, returnFocus, type Opener } from '$lib/components/enc/sheet/sheet-focus';
	import type { PullUp } from '$lib/components/enc/sheet/useSheetDrag.svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { offlineNow } from '$lib/party/connection-banner.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';

	interface Props {
		open: boolean;
		/** `deck` only while On deck has a turn to show; the layout passes `song` otherwise. */
		at: DrawerPart;
		onclose: () => void;
		/** The Now bar's pull-up, when the screen has one. */
		pull?: PullUp;
		card: Snippet;
		line: Snippet;
		room?: Snippet;
		deck?: Snippet;
	}
	let { open = $bindable(), at, onclose, pull, card, line, room, deck }: Props = $props();

	let snap = $state(0);
	let heading = $state<HTMLElement | null>(null);
	let linePart = $state<HTMLElement | null>(null);
	let body = $state<HTMLElement | null>(null);
	let content = $state<HTMLElement | null>(null);
	const pulling = $derived(!open && (pull?.active ?? false));

	$effect.pre(() => {
		if (open) snap = snapFor(at);
	});

	// #5157: closing gives focus back to the pill that opened it; opened cold, to the page's heading.
	let opener: Opener = { el: null, list: null };
	function onCloseAutoFocus(e: Event): void {
		const noted = opener;
		opener = { el: null, list: null };
		if (returnFocus(noted, content)) e.preventDefault();
	}
	async function onOpenAutoFocus(e: Event): Promise<void> {
		e.preventDefault();
		opener = noteOpener();
		// G-23 §6: On deck's own sign takes focus (it focuses itself as it mounts).
		if (at === 'deck') return body?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
		if (at !== 'line') return heading?.focus();
		await tick();
		// G-18 §6: opened at the line, focus lands on the line's own heading (`#ds-line`), else the drawer's.
		const lineHeading = linePart?.querySelector<HTMLElement>('h2, h3');
		(lineHeading ?? heading)?.focus({ preventScroll: true });
		finding = true;
	}

	// Opened at the line: your song is put in view once its row is there (the prototype's `scrollPart`).
	let finding = $state(false);
	$effect(() => {
		if (finding && open && body && linePart) return followYourRow(body, linePart, () => (finding = false));
	});
	$effect.pre(() => {
		if (!open) finding = false;
	});
	// G-23 §6: leaving On deck in the open drawer (its Back) puts focus on the drawer's heading, as opening at the card.
	let was: DrawerPart = 'song';
	$effect(() => {
		const left = open && was === 'deck' && at !== 'deck';
		was = at;
		if (left) void tick().then(() => heading?.focus({ preventScroll: true }));
	});

	function close(): void {
		open = false;
		onclose();
	}
</script>

<BottomSheet
	open={open}
	bind:ref={content}
	size="auto"
	snaps={SNAPS}
	bind:snap={snap}
	reveal={pulling ? pull!.revealed : null}
	rise={!pull?.committed}
	grabLabel={t.drawer.closeHandle}
	busy={false}
	onOpenAutoFocus={onOpenAutoFocus}
	onCloseAutoFocus={onCloseAutoFocus}
	onclose={close}
	aria-label={t.drawer.label}
	data-drawer={at}
>
	<h2 class="vh" tabindex="-1" bind:this={heading}>{t.drawer.nowPlayingVh}</h2>
	<!-- S-01 R5-90 (#4983): the scrim covers the page's banner, so the drawer's head says Reconnecting… itself. -->
	{#if offlineNow(party.connection)}
		<div class="conn" data-region="drawer-conn"><Tag variant="warn" icon={Wifi} label={t.state.conn.chip} /></div>
	{/if}
	<div class="body" bind:this={body}>
		{#if at === 'deck' && deck}
			{@render deck()}
		{:else}
			{@render card()}
			<div bind:this={linePart} data-part="line">{@render line()}</div>
			{#if room}{@render room()}{/if}
		{/if}
	</div>
</BottomSheet>

<style>
	/* `.vh` is app.css's global one (#2308 review). */
	.conn {
		flex: none;
		padding: 0 var(--enc-space-base) var(--enc-space-sm);
	}
	/* The song card, The line and Room an `lg` apart, as the prototype's `.dbody`. */
	.body {
		display: grid;
		align-content: start;
		gap: var(--enc-space-lg);
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 var(--enc-space-base) var(--enc-space-base);
	}
</style>
