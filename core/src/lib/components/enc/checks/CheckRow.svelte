<!-- C12 CheckRow (02 C12, H-04 §3, §5): one setup check, its state as icon and word, one sentence, and its one fix.
     The strings come composed in `check` (H-04's toView); this row only picks which controls show. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import type { CheckView } from '$lib/party/types';
	import type { CheckWords } from './words';
	import { HARD_CHECKS } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import { Spinner } from '$lib/components/ui/spinner';
	import Tag, { type TagVariant } from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import People from '$lib/components/enc/icons/People.svelte';

	let {
		check,
		words: p,
		canHideForRoom,
		offline = false,
		onfix,
		onhide,
		onask
	}: {
		check: CheckView;
		words: CheckWords;
		/** Host or admin on a box check, anyone on a room check; never a hard check (H-04 §4). */
		canHideForRoom: boolean;
		/** The socket is down: server actions wait; Hide and Show still work (H-04 §5). */
		offline?: boolean;
		onfix: (action: string) => void;
		onhide: (scope: 'me' | 'room') => void;
		onask: () => void;
	} = $props();

	const HARD: readonly CheckView['id'][] = HARD_CHECKS;
	// shortcut: H-04's Screens route (C-08); the new-design route lands with that screen.
	const SCREENS = '/room/screens';

	const skipped = $derived(check.hiddenFor === 'room');
	const mine = $derived(check.hiddenFor === 'me');
	const look = $derived(skipped ? 'skipped' : check.state);
	const TAGS: Record<CheckView['state'] | 'skipped', { variant: TagVariant; icon: Component; label: string }> =
		$derived({
			ready: { variant: 'ok', icon: Check, label: p.pill.ready },
			'not-ready': { variant: 'no', icon: Alert, label: p.pill.notReady },
			'needs-you': { variant: 'warn', icon: Info, label: p.pill.needsYou },
			checking: { variant: 'info', icon: Spinner, label: p.pill.checking },
			skipped: { variant: 'neutral', icon: Clock, label: p.pill.skipped }
		});
	const tag = $derived(TAGS[look]);
	// A box check's fix is asking the box's admin; once asked, the row stays Not ready with no Ask (R4B-08).
	const box = $derived(check.fix?.action === 'admin.ask');
	const open = $derived(check.state === 'not-ready' && !mine && !skipped);
	const ask = $derived(open && box && !check.askedAdmin ? check.fix : undefined);
	const fix = $derived(open && !box ? check.fix : undefined);
	const hard = $derived(HARD.includes(check.id));
	const hide = $derived.by(() => {
		if (check.state !== 'not-ready' || skipped || hard) return null;
		if (mine) return { label: p.showAgain, scope: 'me' as const };
		return canHideForRoom
			? { label: p.skipTonight, scope: 'room' as const }
			: { label: p.hideMine, scope: 'me' as const };
	});
	const wait = $derived(offline ? p.wait : undefined);
	// H-04 §3: the TV and sound checks link to the page that fixes them, while they are not ready or skipped; not
	// again when the fix is already that link (a dropped TV's Open Screens).
	const OPEN: Partial<Record<CheckView['id'], { href: string; area: string }>> = $derived({
		tv: { href: SCREENS, area: p.areas.screens },
		sound: { href: '/room/sound', area: p.areas.sound }
	});
	const more = $derived(
		look === 'ready' || look === 'checking' || fix?.action === 'screens.fix' ? undefined : OPEN[check.id]
	);
</script>

<li class="chk" data-check={check.id} data-look={look} data-dashed={offline || mine ? '' : undefined}>
	{#snippet head()}
		<Tag variant={tag.variant} icon={tag.icon} label={tag.label} />
		<strong class="name">{check.name}</strong>
	{/snippet}
	{#if check.details && look !== 'ready'}
		<!-- R5-71 (lean P2): the row head is the disclosure, the reason opens in place under it; no Details button. -->
		<details class="details">
			<!-- The name starts with the head's visible words, its tag and the check, so it holds what the head shows. -->
			<summary class="head" aria-label={p.detailsLabel(`${tag.label} ${check.name}`)}
				><span class="hd">{@render head()}</span><Back class="chev" aria-hidden="true" /></summary
			>
			<p>{check.details}</p>
		</details>
	{:else}
		<div class="head">{@render head()}</div>
	{/if}
	{#if check.line && look !== 'ready'}
		<p class="line">{check.line}</p>
	{/if}
	{#if check.state === 'needs-you'}
		<div class="twin">
			<Button variant="ok" size="mini" disabled={offline} disabledReason={wait} onclick={() => onfix('sound.heard')}
				>{p.heard}</Button
			>
			<Button variant="quiet" size="mini" disabled={offline} disabledReason={wait} onclick={() => onfix('sound.test')}
				>{p.playAgain}</Button
			>
		</div>
	{:else if fix || ask || hide}
		<div class="twin">
			{#if fix?.action === 'screens.fix' || fix?.href}
				<!-- H-04 §5: a dropped TV's fix is the "Open Screens" link, a navigation rather than a server action; so is an
				  admin's Open in Admin (#5274). -->
				<Button variant="quiet" size="mini" href={fix.href ?? SCREENS}>{fix.label}</Button>
			{:else if fix}
				<Button
					variant="secondary"
					size="mini"
					disabled={offline}
					disabledReason={wait}
					onclick={() => onfix(fix.action)}>{fix.label}</Button
				>
			{:else if ask}
				<!-- The prototype's Ask carries the people icon (app.js:1291). -->
				<Button variant="secondary" size="mini" disabled={offline} disabledReason={wait} onclick={onask}
					><People aria-hidden="true" />{ask.label}</Button
				>
			{/if}
			{#if hide}
				<!-- Skip for tonight is the room's, a server write, so it waits offline; Hide and Show are this phone's. -->
				<Button
					variant="quiet"
					size="mini"
					disabled={offline && hide.scope === 'room'}
					disabledReason={hide.scope === 'room' ? wait : undefined}
					aria-label={hide.label === p.hideMine ? p.hideMineLabel : undefined}
					onclick={() => onhide(hide.scope)}>{hide.label}</Button
				>
			{/if}
		</div>
	{/if}
	{#if more}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a fixed Room settings route. -->
		<a class="more" href={more.href}>{p.open(more.area)}</a>
	{/if}
</li>

<style>
	.chk {
		display: grid;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		list-style: none;
		min-width: 0;
	}
	.chk[data-look='ready'],
	.chk[data-look='skipped'] {
		padding: var(--enc-space-sm) var(--enc-space-md);
	}
	.chk[data-look='not-ready'] {
		border-color: var(--enc-color-status-error-fg);
	}
	.chk[data-look='needs-you'] {
		border-style: dashed;
		border-color: var(--enc-color-status-warn-fg);
	}
	.chk[data-look='checking'] {
		border-color: var(--enc-color-status-info-fg);
	}
	/* Offline (stale) or hidden on this phone. */
	.chk[data-dashed] {
		border-style: dashed;
		background: var(--enc-color-surface-sunken);
	}
	/* The prototype's `.chkh`: the chip and the name share a line when both fit; when they don't, the name drops whole
	   under the chip (#4451, DL-BLD-79), and breaks inside a word only if that word alone is wider than the row. */
	.head,
	.hd {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.name {
		font-size: var(--enc-font-size-phone-body);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
		overflow-wrap: break-word;
		min-inline-size: 0;
	}
	.line,
	.details p {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
	.details p {
		margin-block-start: var(--enc-space-xs);
	}
	.twin {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.twin > :global(*) {
		flex: 1 1 10rem;
	}
	.more {
		display: flex;
		align-items: center;
		min-block-size: var(--enc-size-tap-min);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-primary);
	}
	/* The prototype's `.detr`: the whole head is the summary, a chevron at its end that turns when open. */
	/* The head draws at the prototype's height; its tap box reaches into the row's padding and gap, ≥ tap-min. The
	   margin takes back exactly the padding, so the 44 px box (a 26 px line + 2 × 9) leaves the row at 42 (#3750). */
	.details summary {
		--reach: calc(var(--enc-space-xs) + 1px);
		min-block-size: var(--enc-size-tap-min);
		padding-block: var(--reach);
		margin-block: calc(-1 * var(--reach));
		cursor: pointer;
		list-style: none;
		/* The chip and name wrap inside `.hd`, so the chevron stays at the summary's end on the first line. */
		flex-wrap: nowrap;
	}
	.details summary .hd {
		flex: 1 1 0;
		min-inline-size: 0;
	}
	.details summary::-webkit-details-marker {
		display: none;
	}
	.details :global(.chev) {
		flex: none;
		margin-inline-start: auto;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
		transform: scaleX(-1);
		transition: transform var(--enc-motion-duration-ui);
	}
	.details[open] :global(.chev) {
		transform: rotate(-90deg);
	}
	/* Reduced motion (the OS's or G-35's): the chevron turns without the sweep. */
	@media (prefers-reduced-motion: reduce) {
		.details :global(.chev) {
			transition: none;
		}
	}
	:global(html[data-motion='reduce']) .details :global(.chev) {
		transition: none;
	}
</style>
