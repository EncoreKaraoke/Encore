<!-- C9's one sheet (02 C9): BottomSheet on phone and tablet, the shadcn Dialog at ≥ 64em (C-SHT-03). Labelled by its
  own title (C-SHT-06), which takes focus on open (C-SHT-02); bits-ui traps focus and returns it to the opener. -->
<script lang="ts">
	import { Dialog as Prim } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { t } from '$lib/copy';
	import BottomSheet from './BottomSheet.svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { toast } from '$lib/ui/toast';
	import { party } from '$lib/party/store.svelte';
	import ConnChip from '$lib/components/enc/disclosure/ConnChip.svelte';

	interface Props {
		open: boolean;
		title: string;
		subtitle?: string;
		size?: 'auto' | 'half' | 'tall';
		role?: 'dialog' | 'alertdialog';
		lead?: Snippet;
		/** The wide dialog keeps `lead` too (G-10's art); without it the dialog drops it. */
		wideLead?: boolean;
		/** A ‹ before the title, drawn as the × is (the prototype's `.sh .ibtn`, 44 px), e.g. the Room sheet's (H-05). */
		back?: { label: string; onclick: () => void };
		/** Drawn inside the title after its text, e.g. the Room sheet's HOST tag (H-05). */
		tag?: Snippet;
		/** A head button before the ×, drawn as it is, e.g. G-10's ⋯ More (R5-18). */
		more?: Snippet;
		footer?: Snippet;
		/** None for a sheet that is its title and footer (H-07's gone sheet, lean). */
		children?: Snippet;
		onclose?: () => void;
		/** Confirm's working state: closing is blocked and × is disabled (S-06 §5). */
		busy?: boolean;
		/** Passed to the dialog element, e.g. `aria-describedby`, `aria-description`, `data-region`. */
		[attr: string]: unknown;
	}
	let {
		open = $bindable(),
		title,
		subtitle,
		size = 'auto',
		role = 'dialog',
		lead,
		wideLead = false,
		back,
		tag,
		more,
		footer,
		children,
		onclose,
		busy = false,
		...rest
	}: Props = $props();

	const wide = $derived(layout.size === 'wide');
	// The banner's own offline (S-01): connecting at boot isn't, so a page with no room socket never shows the chip.
	const offline = $derived(party.connection === 'offline' || party.connection === 'reconnecting');
	const titleId = $props.id();
	let heading = $state<HTMLElement | null>(null);
	let content = $state<HTMLElement | null>(null);

	// bits-ui's Content writes role="dialog" over a passed role, so a Confirm's alertdialog is set once it mounts.
	$effect(() => content?.setAttribute('role', role));
	// S-05 §3: a sheet opening clears any toast (the drawer is no sheet here: its toast sits above it).
	$effect(() => {
		if (open) toast.dismiss();
	});

	// A body that scrolls (320 at 130 %, C-SHT-01) takes focus so the keyboard can scroll it (SC 2.1.1); one that fits
	// stays out of the tab order. As a stop it is a region named by the title, so a screen reader names it rather than
	// reading the whole body out (#4686).
	let body = $state<HTMLElement | null>(null);
	let scrolls = $state(false);
	// #4841: a phone sheet whose body would scroll in under about three lines (G-10 at 320 × 568 and 130 %: 21 px, its
	// tag cut in half) scrolls as one instead: head, body and footer in order, nothing drawn over the body. Set once per
	// opening, as the body then takes its full height and would no longer look squeezed. So does one whose head and
	// footer alone outgrow it (G-10's last call at 200 %, #5189), or its footer's buttons would sit off the screen.
	// shortcut: not undone by a resize while open (a rotate); upgrade if a sheet must regain its own scroll in place.
	let cramped = $state(false);
	$effect(() => {
		if (!open) cramped = false;
	});
	$effect(() => {
		const el = body;
		const sheet = el?.parentElement;
		if (!el || !sheet) return;
		const measure = () => {
			scrolls = el.scrollHeight > el.clientHeight + 1;
			if (wide) return;
			if (scrolls && el.clientHeight < 5 * parseFloat(getComputedStyle(el).fontSize)) cramped = true;
			if (sheet.scrollHeight > sheet.clientHeight + 1) cramped = true;
		};
		const ro = new ResizeObserver(measure);
		for (const part of sheet.children) ro.observe(part);
		for (const child of el.children) ro.observe(child);
		measure();
		return () => ro.disconnect();
	});

	function close(): void {
		if (busy) return;
		open = false;
		onclose?.();
	}
	// S-06 §6 (#4989): focus goes back to the opener, or, when closing took it away (a row's Remove), to the heading of
	// the list it was in. Both are noted as the sheet opens, before its own title takes focus.
	let opener: HTMLElement | null = null;
	let listHeading: HTMLElement | null = null;
	function focusTitle(e: Event): void {
		e.preventDefault();
		const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		// A menu's item opened it (a row's ⋯): the menu goes as it closes, so its trigger is the opener.
		const menu = active?.closest<HTMLElement>('[role="menu"]');
		const trigger = menu?.id ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`) : null;
		opener = trigger ?? active;
		listHeading = opener && headingOf(opener);
		heading?.focus();
	}
	/** The nearest heading around the opener that goes with neither it nor its row: its list's, else its page's. */
	function headingOf(el: HTMLElement): HTMLElement | null {
		const row = el.closest('li, [role="listitem"], [role="row"]') ?? el;
		for (let at = row.parentElement; at && at !== document.body; at = at.parentElement) {
			const h = [...at.querySelectorAll<HTMLElement>('h1, h2, h3, h4')].find((h) => !row.contains(h));
			if (h) return h;
		}
		return null;
	}
	function focusBack(e: Event): void {
		const to = opener;
		const noted = listHeading;
		opener = listHeading = null;
		if (!to) return;
		// The page already put focus somewhere of its own (G-20 §6's next row): it stays there.
		const now = document.activeElement;
		if (!to.isConnected && now && now !== document.body && !content?.contains(now)) return e.preventDefault();
		// Its list went too, or it was in a sheet that has gone: the page's heading, then.
		const back = to.isConnected ? to : noted?.isConnected ? noted : document.querySelector<HTMLElement>('main h1, h1');
		if (!back) return;
		e.preventDefault();
		if (back !== to && !back.hasAttribute('tabindex')) back.setAttribute('tabindex', '-1');
		back.focus();
	}
</script>

{#snippet inner(withLead: boolean)}
	<header class="head" class:phone={!wide} data-region="sheet-head">
		<!-- The prototype's `.sh .t`: the subtitle sits under the title, beside the ×. -->
		<div class="t">
			<Prim.Title bind:ref={heading} id={titleId} level={2} tabindex={-1} class="title"
				>{title}{#if tag}{' '}{@render tag()}{/if}</Prim.Title
			>
			{#if subtitle}<Prim.Description class="enc-sheet-sub"><DotLine text={subtitle} /></Prim.Description>{/if}
		</div>
		<!-- S-01 R5-90 (#4983): the scrim covers the page's banner, so the head says Reconnecting… itself. -->
		{#if offline}<span class="conn"><ConnChip offline /></span>{/if}
		<!-- After the title in the DOM, first on screen: the focus order is title, ‹, × (S-06 §6, H-05 §6). -->
		{#if withLead && back}
			<button type="button" class="x back" aria-label={back.label} disabled={busy} onclick={back.onclick}
				><Back aria-hidden="true" /></button
			>
		{:else if withLead && lead}<span class="lead">{@render lead()}</span>{/if}
		{@render more?.()}
		<Prim.Close class="x" aria-label={t.state.close} disabled={busy}><Close aria-hidden="true" /></Prim.Close>
	</header>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="body"
		data-region="sheet-body"
		data-cramped={cramped ? '' : undefined}
		bind:this={body}
		tabindex={scrolls ? 0 : undefined}
		role={scrolls ? 'region' : undefined}
		aria-labelledby={scrolls ? titleId : undefined}
	>
		{@render children?.()}
	</div>
	{#if footer}<footer class="foot" data-region="sheet-foot">{@render footer()}</footer>{/if}
{/snippet}

{#if wide}
	<Dialog.Root bind:open={open} onOpenChange={(o) => !o && close()}>
		<Dialog.Content
			bind:ref={content}
			showCloseButton={false}
			data-enc-sheet="wide"
			data-size={size}
			data-region="sheet"
			aria-labelledby={titleId}
			escapeKeydownBehavior={busy ? 'ignore' : 'close'}
			interactOutsideBehavior={busy ? 'ignore' : 'close'}
			onOpenAutoFocus={focusTitle}
			onCloseAutoFocus={focusBack}
			{...rest}
		>
			{@render inner(wideLead)}
		</Dialog.Content>
	</Dialog.Root>
{:else}
	<BottomSheet
		bind:open={open}
		bind:ref={content}
		size={size}
		busy={busy}
		onOpenAutoFocus={focusTitle}
		onCloseAutoFocus={focusBack}
		onclose={close}
		aria-labelledby={titleId}
		{...rest}
	>
		{@render inner(true)}
	</BottomSheet>
{/if}

<style>
	/* The wide dialog: 546 px, all corners round, footer clipped to them (C-SHT-03, S-06 §3). Unlayered, so it wins
	   over the vendored content's utilities. */
	:global([data-enc-sheet='wide']) {
		display: flex;
		flex-direction: column;
		gap: 0;
		width: calc(var(--enc-size-phone) * 1.4);
		max-width: calc(100% - 2 * var(--enc-space-base));
		/* Inside the prototype's wide `.layer` padding (2xl each side). */
		max-height: calc(100dvh - 2 * var(--enc-space-2xl));
		padding: 0;
		overflow: hidden;
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-sheet);
		animation: enc-fade var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	/* A tall sheet keeps the prototype's `.sheet.tall` height at wide too: 92 % of the wide `.layer`'s room inside its
	   2xl padding (the layer covers the Now strip). */
	:global([data-enc-sheet='wide'][data-size='tall']) {
		height: calc((100dvh - 2 * var(--enc-space-2xl)) * 0.92);
	}
	/* A half sheet fits its content, with no floor, up to 90 % of the viewport inside its 2xl margin; past that its body
	   scrolls (DL-BLD-75, #3738). */
	:global([data-enc-sheet='wide'][data-size='half']) {
		max-height: min(90dvh, 100dvh - 2 * var(--enc-space-2xl));
	}
	.head {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: 0 var(--enc-space-base) var(--enc-space-sm);
		flex: none;
	}
	:global([data-enc-sheet='wide']) .head {
		padding-top: var(--enc-space-base);
	}
	.lead,
	.back {
		order: -1;
		flex: none;
	}
	.t {
		flex: 1;
		min-width: 0;
	}
	/* Centred on the 44 px × beside it. */
	.conn {
		flex: none;
		align-self: center;
	}
	/* G-10 at 320: beside a lead's art, a ⋯ and the ×, the title had about 70 px and broke inside a word ("Dancin/g
	   Queen"). Below 22.5em a phone sheet with a lead puts its title on its own row under them instead, at any text
	   size (the ruling on #4833). */
	@media (width < 22.5em) {
		.head.phone:has(> .lead) {
			flex-wrap: wrap;
		}
		.head.phone:has(> .lead) .t {
			order: 1;
			flex-basis: 100%;
		}
		/* The ⋯ and the × keep the row's end. */
		.head.phone > .lead {
			margin-inline-end: auto;
		}
	}
	/* A ‹ sheet (H-05's Room sheet) at 130 % text: the title, with its HOST tag, takes its own row under the ‹ and the ×,
	   so it never breaks inside a word beside them. */
	:global(html[data-text='130']) .head.phone:has(> .back) {
		flex-wrap: wrap;
	}
	:global(html[data-text='130']) .head.phone:has(> .back) .t {
		order: 1;
		flex-basis: 100%;
	}
	:global(html[data-text='130']) .head.phone > .back {
		margin-inline-end: auto;
	}
	/* The prototype's `h2` in `.sh`: the sign face, condensed and bold, at title size with display tracking. */
	.head :global(.title) {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		overflow-wrap: anywhere;
	}
	/* The title takes focus on open so a screen reader starts there; it is not a control, so it draws no ring. */
	.head :global(.title:focus-visible) {
		outline: none;
	}
	/* The prototype's `.sh .ibtn`: a filled round button with a hairline edge. */
	.head :global(.x) {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		padding: 0;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
	}
	.head :global(.x svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.head :global(.x:disabled) {
		opacity: 0.5;
	}
	/* The subtitle is bits-ui's element, so the rule is global: its own class keeps it to this sheet's subtitle, never
	   a page's `.sub`. */
	.t :global(.enc-sheet-sub) {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		/* The prototype's every `p` wraps `pretty`, so a song's last word never sits alone on its line. */
		text-wrap: pretty;
	}
	/* Each "a · b" item stays on one line, cut with an ellipsis where it is wider than the head, so an artist never
	   breaks mid-name (#4179). */
	.t :global(.enc-sheet-sub .it) {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		vertical-align: top;
	}
	/* #5063: at 130 % text on a phone, beside the × a song's title in the subtitle was cut to about 20 characters
	   ("Valerie (Live at BBC M…"). There the subtitle runs under the title and the × at the head's full width, and an item
	   still wider than that wraps between its words. Not a ‹ or lead sheet: their titles already take a row of their own. */
	:global(html[data-text='130']) .head.phone:not(:has(> .back, > .lead)):has(:global(.enc-sheet-sub)) {
		flex-wrap: wrap;
		row-gap: 0;
	}
	:global(html[data-text='130']) .head.phone:not(:has(> .back, > .lead)) .t:has(:global(.enc-sheet-sub)) {
		display: contents;
	}
	:global(html[data-text='130']) .head.phone:not(:has(> .back, > .lead)) :global(.title) {
		flex: 1;
		min-width: 0;
	}
	:global(html[data-text='130']) .head.phone:not(:has(> .back, > .lead)) :global(.enc-sheet-sub) {
		order: 1;
		flex-basis: 100%;
	}
	:global(html[data-text='130']) .head.phone:not(:has(> .back, > .lead)) :global(.enc-sheet-sub .it) {
		white-space: normal;
	}
	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 0 var(--enc-space-base) var(--enc-space-base);
		color: var(--enc-color-text-secondary);
	}
	/* #4841: a cramped body takes its full height and the sheet scrolls as one, the footer after it. */
	.body[data-cramped] {
		flex: none;
		overflow-y: visible;
	}
	:global(.enc-sheet:has(> [data-region='sheet-body'][data-cramped])) {
		overflow-y: auto;
	}
	/* A sheet that is its title and footer has no body, nor its foot padding (C-25's Expired, #3700). */
	.body:empty {
		display: none;
	}
	/* The prototype's `.sbody` / `.sfoot` (app.css): the body ends a full step above the footer's hairline. */
	.foot {
		display: grid;
		gap: var(--enc-space-xs);
		flex: none;
		padding: var(--enc-space-sm) var(--enc-space-base) var(--enc-space-base);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-base);
	}
	/* `.sfoot .btn-quiet`: the footer's second choice is a 48 px step down from the main action's 56. */
	.foot :global([data-enc-variant='quiet']) {
		min-height: var(--enc-size-tap);
	}
</style>
