<!-- The Room settings shell (C-04 §3.1, ENC-WIDE-005): every /room/* page renders its body inside it. The head (Back
  one level up, the h1), the C-24 plate and a disabled fieldset while the page's control is locked or the phone is
  offline, then the body. On both shells the page opens alone, with Back (AT-W-27): the canvas's centre column never
  reaches the old 55em split view, so its area list is gone (#6090). The (client) shell's S-01 banner sits first in
  the body (screen-banner.ts). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { page } from '$app/state';
	import type { RoomControl } from '$lib/party/phone-view';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import LockPlate from '$lib/client/host/LockPlate.svelte';
	import { holdLockClock, lockClock } from '$lib/client/host/locked.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { ADMIN_DOOR } from '$lib/client/you/admin-door';
	import { screenBanner } from '$lib/client/shell/screen-banner';
	import { askHost } from './ask-host';
	import { opensInMin } from '$lib/client/drawer/controls';
	import { roomSplit } from './room-split';

	interface Props {
		/** The page's h1, focused on arrival. */
		title: string;
		/** The parent URL Back goes to: '/room', '/room/people', '/room/crates' (C-01 passes '/you'). */
		back: string;
		/** The lock that gates this page (03 §1.5); null for a page no lock closes (C-01, R4B-07). */
		control: RoomControl | null;
		/** What the C-24 plate says is locked, as written: the page's own area (C-02 passes "Turns"). Defaults to the
		 *  control's label ("Turns and TV look"). */
		lockWhat?: string;
		/** The screen ID for data-screen (DS-13), e.g. 'C-04'. */
		screen: string;
		/** Drawn after the h1 in the title row, e.g. C-23's HOST badge. */
		tag?: Snippet;
		/** The page waits offline itself, so the shell leaves it enabled (C-01: H-04's Hide on my phone still works). */
		ownOffline?: boolean;
		/** The page turns its own controls off while locked, so a tap can open C-24 (C-08: a card, Add a screen). */
		ownLocked?: boolean;
		/** ENC-NGSET-014: the page is the canvas's list and detail, so it takes the column's whole width. */
		full?: boolean;
		children: Snippet;
	}
	let {
		title,
		back,
		control,
		lockWhat,
		screen,
		tag,
		ownOffline = false,
		ownLocked = false,
		full = false,
		children
	}: Props = $props();

	// ENC-NGSET-014: on the canvas the page opens on the right of Room settings' list, which owns the head, the banner,
	// Back and focus; this shell keeps only the C-24 plate and the fieldset, and tells the list its title and parent.
	const split = roomSplit();
	$effect(() => {
		if (split) split.page = { title, back };
	});

	const online = $derived(party.connection === 'online');
	const hostId = $derived(party.room?.host?.by.singerId ?? null);
	const host = $derived(hostId ? party.personView(hostId) : null);
	const locked = $derived(control !== null && party.me?.capabilities[control] === 'locked');
	// C-24 shape F's quiet-host countdown on core's clock (#3903), the C-24 sheet's own 15 s clock (`lockClock`).
	$effect(() => {
		if (locked) return holdLockClock(() => party.serverNow());
	});
	const quietMin = $derived(opensInMin(party.room?.host?.away, lockClock.now || party.serverNow()));
	// S-01 §3: the shell's connection banner sits first in the body, under the title (every /room/* route owns it).
	const ownBanner = split ? () => null : screenBanner();
	const banner = $derived(ownBanner());

	// Back one level up: history.back() when that page is the one we came from, else a push to it (C-04 §3.1).
	// The h1 takes focus once the navigation is done: SvelteKit's own focus reset runs before afterNavigate.
	let cameFrom: string | null = null;
	let heading = $state<HTMLElement | null>(null);
	// Holding the two panes, the h1 takes it only on arriving from outside Room settings: between its pages the panes
	// move focus (opening a row, back).
	afterNavigate(({ from }) => {
		cameFrom = from?.url.pathname ?? null;
		if (!(full && cameFrom && /^\/room(\/|$)/.test(cameFrom))) heading?.focus({ preventScroll: true });
	});
	function goBack(): void {
		// Only when that entry is the app's own: a cold load's Back never leaves Encore (AR-42, #5022).
		if (cameFrom === back && hasAppEntryBefore()) history.back();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `back` is a Room settings route or /you, given by the page.
		else void goto(back);
	}

	// G-36 §8's admin door, over any Room settings page (The box's row, the hub's or the area list's): a shallow entry,
	// loaded when it opens (AR-08).
	const doorSheet = lazySheet(ADMIN_DOOR, () => import('$lib/client/you/AdminDoor.svelte'));
	const doorOpen = $derived(page.state.sheet === ADMIN_DOOR);
	$effect(() => {
		if (doorOpen) void doorSheet.load();
	});
</script>

{#snippet plateAndBody()}
	{#if locked && control}
		{@const name = host?.firstName ?? t.singer.host}
		<LockPlate
			lock={host ? { by: host } : null}
			title={t.host.locked.plateLead(name)}
			body={(party.room?.host?.all
				? t.host.locked.allPlate
				: t.host.locked.plateBody(lockWhat ?? t.host.control[control].label)) +
				(quietMin === null ? '' : t.host.locked.plateQuiet(quietMin))}
		>
			{#snippet action()}
				{#if host}
					<Button
						variant="quiet"
						size="mini"
						offline={!online}
						onclick={() => void askHost({ kind: 'other', name, ask: control ?? 'host' })}
						data-ask>{t.host.ask(name)}</Button
					>
				{/if}
			{/snippet}
		</LockPlate>
	{/if}
	<fieldset class="contents" disabled={(locked && !ownLocked) || (!online && !ownOffline)}>
		{@render children()}
	</fieldset>
{/snippet}

{#if split}
	<div class="room in-split" data-screen={screen} data-region="room-page">
		<div class="body split-body" data-region="room-body">{@render plateAndBody()}</div>
	</div>
{:else}
	<!-- The shell is the screen's `main` landmark, as on every other tab (#4791). -->
	<main class="room" class:full={full} data-screen={screen}>
		<!-- Holding the two panes, the page and body regions are the open page's (one each on screen). -->
		<div class="col" data-region={full ? 'room-split-page' : 'room-page'}>
			<div class="head" data-region="room-head">
				<span class="back"
					><Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={goBack}
						><Back aria-hidden="true" /></Button
					></span
				>
				<h1 tabindex="-1" bind:this={heading}>{title}</h1>
				{#if tag}<span class="tag">{@render tag()}</span>{/if}
			</div>
			<div class="body" data-region={full ? 'room-split-body' : 'room-body'}>
				{@render banner?.()}
				{@render plateAndBody()}
			</div>
		</div>
	</main>
{/if}

{#if doorSheet.component && !split}
	<doorSheet.component open={doorOpen} />
{/if}

<style>
	/* The shell fills the page down to the Now bar (NowBar publishes --dock-h), each level a column, so a page's foot
	   (`margin-top: auto`) sits at the bottom, as the prototype's `.bd` with its `.go`. */
	/* Still a size container, so the parts' unnamed `@container` queries (SongCard's) resolve to the page as before. */
	.room {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: calc(100dvh - var(--dock-h, 0rem));
	}
	.col {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap-min);
		padding: var(--enc-space-xs) var(--enc-space-base) 0;
	}
	h1 {
		margin: 0;
		/* phone.css's page title: a size down at 320, as the prototype's `.top h2.big`. */
		font-size: var(--enc-font-size-page-title);
	}
	h1:focus-visible {
		outline: none;
	}
	.tag {
		margin-inline-start: auto;
	}
	/* The title row sits one `lg` gap above the first group, as in the prototype's page (#2810). */
	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-lg) var(--enc-space-base) var(--enc-space-xl);
	}
	.contents {
		display: contents;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
	/* ENC-NGSET-014: the open page on the right of the list, which already pads the column. */
	.room.in-split {
		min-height: 0;
	}
	.body.split-body {
		padding: 0;
	}
	/* Under 64em the open page is the only pane and its back row names it (settings.md §1 Wide): the list's head goes. */
	@media (width < 64em) {
		.room:has(:global(.split.w-det)) > .col > .head {
			display: none;
		}
	}
	/* Tablet: the page is 1.8 phones wide, centred (C-04 §3.1). */
	@media (min-width: 37.5em) {
		/* The prototype's `.scr>.bd`: the gutters centre the 1.8 phones and are at least `xl`, so a narrower column (the
		   panel open) keeps them. Said as the gutter, not a max-width plus `xl`, so the column lands on the prototype's
		   pixel (`xl` is a fraction of one). */
		.head,
		.body {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 1.8) / 2);
		}
		/* The canvas's centre column already holds the gutter (#6348). */
		.full .head,
		.full .body {
			padding-inline: 0;
		}
	}
</style>
