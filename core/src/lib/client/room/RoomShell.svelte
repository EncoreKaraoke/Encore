<!-- The Room settings shell (C-04 §3.1, ENC-WIDE-005): every /room/* page renders its body inside it. The head (Back
  one level up, the h1), the C-24 plate and a disabled fieldset while the page's control is locked or the phone is
  offline, then the body. The shell is its own size container (the CSS container named `main`): from a 55em column the area list sits on the
  left and the page beside it, with no Back; below that they stack and only the page shows. The (client) shell's S-01
  banner sits first in the body (screen-banner.ts). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { page } from '$app/state';
	import type { RoomControl } from '$lib/contract';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import LockPlate from '$lib/client/host/LockPlate.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { ADMIN_DOOR } from '$lib/client/you/admin-door';
	import { screenBanner } from '$lib/client/shell/screen-banner';
	import RoomAreas from './RoomAreas.svelte';
	import { areaOf } from './areas';
	import { askHost } from './ask-host';
	import { opensInMin } from '$lib/client/drawer/controls';

	interface Props {
		/** The page's h1, focused on arrival. */
		title: string;
		/** C-01 §4: the hub's title in the split view ("Ready for tonight"). */
		titleSplit?: string;
		/** The parent URL Back goes to: '/room', '/room/people', '/room/crates' (C-01 passes '/you'). */
		back: string;
		/** The lock that gates this page (03 §1.5); null for a page no lock closes (C-01, R4B-07). */
		control: RoomControl | null;
		/** What the C-24 plate says is locked, as written: the page's own area (C-02 passes "Turns"). Defaults to the
		 *  control's label ("Turns, TV look and sound"). */
		lockWhat?: string;
		/** The screen ID for data-screen (DS-13), e.g. 'C-04'. */
		screen: string;
		/** Drawn after the h1 in the title row, e.g. C-23's HOST badge. */
		tag?: Snippet;
		/** The page waits offline itself, so the shell leaves it enabled (C-01: H-04's Hide on my phone still works). */
		ownOffline?: boolean;
		/** The page turns its own controls off while locked, so a tap can open C-24 (C-08: a card, Add a screen). */
		ownLocked?: boolean;
		children: Snippet;
	}
	let {
		title,
		titleSplit,
		back,
		control,
		lockWhat,
		screen,
		tag,
		ownOffline = false,
		ownLocked = false,
		children
	}: Props = $props();

	const online = $derived(party.connection === 'online');
	const hostId = $derived(party.room?.host?.by.singerId ?? null);
	const host = $derived(hostId ? party.personView(hostId) : null);
	const locked = $derived(control !== null && party.me?.capabilities[control] === 'locked');
	// C-24 shape F's quiet-host countdown, each minute on core's clock, as the hub's host card (#3903).
	let nowMs = $state(party.serverNow());
	$effect(() => {
		if (!locked) return;
		nowMs = party.serverNow();
		const id = setInterval(() => (nowMs = party.serverNow()), 60_000);
		return () => clearInterval(id);
	});
	const quietMin = $derived(opensInMin(party.room?.host?.away, nowMs));
	// S-01 §3: the shell's connection banner sits first in the body, under the title (every /room/* route owns it).
	const ownBanner = screenBanner();
	const banner = $derived(ownBanner());

	// Back one level up: history.back() when that page is the one we came from, else a push to it (C-04 §3.1).
	// The h1 takes focus once the navigation is done: SvelteKit's own focus reset runs before afterNavigate.
	let cameFrom: string | null = null;
	let heading = $state<HTMLElement | null>(null);
	afterNavigate(({ from }) => {
		cameFrom = from?.url.pathname ?? null;
		heading?.focus({ preventScroll: true });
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

<!-- The shell is the screen's `main` landmark, as on every other tab (#4791). -->
<main class="room" data-screen={screen}>
	<div class="split">
		<RoomAreas current={areaOf(page.url.pathname)} />
		<div class="col" data-region="room-page">
			<div class="head" data-region="room-head">
				<span class="back"
					><Button variant="secondary" size="icon" aria-label={t.room.shell.back} onclick={goBack}
						><Back aria-hidden="true" /></Button
					></span
				>
				<h1 tabindex="-1" bind:this={heading} class:two={!!titleSplit}>
					<!-- The space keeps the h1's text "Room settings Ready for tonight", not one run-on word. -->
					<span class="t-one">{title}</span>{#if titleSplit}{' '}<span class="t-split">{titleSplit}</span>{/if}
				</h1>
				{#if tag}<span class="tag">{@render tag()}</span>{/if}
			</div>
			<div class="body" data-region="room-body">
				{@render banner?.()}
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
			</div>
		</div>
	</div>
</main>

{#if doorSheet.component}
	<doorSheet.component open={doorOpen} />
{/if}

<style>
	/* The shell is the size container the split view asks (C-04 §3.1: `@container main`), so it splits by its own
	   width: the wide layout's page column, never the 1.8-phone column inside it. */
	/* The shell fills the page down to the Now bar (NowBar publishes --dock-h), each level a column, so a page's foot
	   (`margin-top: auto`) sits at the bottom, as the prototype's `.bd` with its `.go`. */
	.room {
		container: main / inline-size;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: calc(100dvh - var(--dock-h, 0rem));
	}
	.split,
	.col {
		display: flex;
		flex: 1;
		flex-direction: column;
	}
	/* Below 55em only the page shows; its in-page area list is C-01's. */
	.split > :global([data-region='room-areas']) {
		display: none;
	}
	.col {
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
		/* phone.css's page title: a size down at 320 and at 130 %, as the prototype's `.top h2.big`. */
		font-size: var(--enc-font-size-page-title);
	}
	h1:focus-visible {
		outline: none;
	}
	.tag {
		margin-inline-start: auto;
	}
	.t-split {
		display: none;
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
	/* Tablet: the page is 1.8 phones wide, centred (C-04 §3.1). */
	@media (min-width: 37.5em) {
		/* The prototype's `.scr>.bd`: the gutters centre the 1.8 phones and are at least `xl`, so a narrower column (the
		   panel open) keeps them. Said as the gutter, not a max-width plus `xl`, so the column lands on the prototype's
		   pixel (`xl` is a fraction of one). */
		.head,
		.body {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 1.8) / 2);
		}
	}
	/* The split view (C-04 §3.1, C-01 §4): the area list on the left, its own scroller, then the page, with no Back.
	   At 130 % text the column must be wider to split, since the query is in em. */
	@container main (min-width: 55em) {
		.split {
			flex-direction: row;
			align-items: stretch;
		}
		.split > :global([data-region='room-areas']) {
			display: grid;
			flex: 0 0 calc(var(--enc-size-tile) * 2.35);
			align-self: start;
			position: sticky;
			top: 0;
			/* Its own scroller, ending above the Now bar (NowBar publishes --dock-h). */
			max-height: calc(100dvh - var(--dock-h, 0rem));
			overflow-y: auto;
			background: var(--enc-color-surface-sunken);
			border-right: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		}
		.col {
			flex: 1;
			max-width: none;
			margin-inline: 0;
			padding-inline: var(--enc-space-2xl);
		}
		/* `.crdet > *`: the column's 2xl is the page's only inset, so the title and the groups start at its edge. */
		.head,
		.body {
			max-width: calc(var(--enc-size-phone) * 2.2);
			padding-inline: 0;
		}
		/* With no Back, the title row keeps the prototype's `.top` height (`size.tap`) under the page's `xs` top inset (the
		   prototype's `.bd`), so the groups don't ride up. The head is border-box, so its own `xs` padding is added. */
		.head {
			min-height: calc(var(--enc-size-tap) + var(--enc-space-xs));
		}
		/* The hub's own area list is the left column's; Tonight's moments have no row there, so they stay. */
		.back,
		.body :global([data-region='room-hub-areas'] > :not([data-region='room-moments'])) {
			display: none;
		}
		/* C-01 §4: on the hub the split view's title is its own ("Ready for tonight"). */
		h1.two .t-split {
			display: inline;
		}
		h1.two .t-one {
			display: none;
		}
	}
</style>
