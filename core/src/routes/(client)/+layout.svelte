<!-- (client) (01 §3, AR-09): the shell, the shared PartyClient, the banner slot, the Toaster, the Now bar (G-18) with
  the app navigation (G-19), and the drawer it opens with the song card and its reactions (G-27) over The line (G-20).
  The room controls (H-05) are the card's playback row and the Room row and sheet. Wide, the bar is the rail and the
  docked strip (ENC-WIDE-001), and the drawer is the side panel beside the page (ENC-WIDE-002). -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import '../../phone.css';
	import { page } from '$app/state';
	import EncShell from '$lib/client/shell/EncShell.svelte';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import NowDrawer from '$lib/client/drawer/NowDrawer.svelte';
	import { nowPull } from '$lib/client/nowbar/now-pull.svelte';
	import PartyNowCard from '$lib/client/drawer/PartyNowCard.svelte';
	import PartyLine from '$lib/client/drawer/PartyLine.svelte';
	import PartyRoom from '$lib/client/drawer/PartyRoom.svelte';
	import PartyDeck, { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import type { DrawerPart } from '$lib/client/drawer/snaps';
	import PartyBecomeHost from '$lib/client/host/PartyBecomeHost.svelte';
	import PartyTakeHost from '$lib/client/host/PartyTakeHost.svelte';
	import PartyLocked from '$lib/client/host/PartyLocked.svelte';
	import PartyAddScreen from '$lib/client/room/PartyAddScreen.svelte';
	import { untrack } from 'svelte';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		closeOverlay,
		closePanel,
		openDrawer,
		openDuetCold,
		openSheetCold,
		useLandedUrl
	} from '$lib/client/shell/history.svelte';
	import { useBuildReload } from '$lib/client/shell/build-reload';
	import { cameBack, noteEntry } from '$lib/client/shell/back';
	import { useDuetToasts } from '$lib/client/duet/duet-toasts.svelte';
	import SidePanel from '$lib/client/drawer/SidePanel.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { currentPlace } from '$lib/client/nav/place';
	import WakingRoom from '$lib/client/moment/WakingRoom.svelte';
	import SingingOverlay from '$lib/client/turn/SingingOverlay.svelte';
	import { party } from '$lib/party/store.svelte';

	let { data, children } = $props();

	// G-10: the song sheet opens over whichever page a card was tapped on, loaded the first time it's needed (AR-08).
	const songSheet = lazySheet('song', () => import('$lib/client/song/SongSheet.svelte'));
	const songId = $derived(page.state.sheet === 'song' ? page.state.song : undefined);
	$effect(() => {
		if (songId) void songSheet.load();
	});
	// Its Report a lyrics problem sheet, which takes the song sheet's entry.
	const reportSheet = lazySheet('report', () => import('$lib/client/song/ReportSheet.svelte'));
	const reportId = $derived(page.state.sheet === 'report' ? page.state.song : undefined);
	$effect(() => {
		if (reportId) void reportSheet.load();
	});
	// G-14: New playlist or Rename, a sheet on the page's own URL, loaded the first time it opens (AR-08).
	const nameSheet = lazySheet('playlist-name', () => import('$lib/client/playlists/PlaylistNameSheet.svelte'));
	const naming = $derived(page.state.sheet === 'playlist-name');
	$effect(() => {
		if (naming) void nameSheet.load();
	});
	// G-15: Save to playlist at its shallow `/save/[mediaId]`, over the song sheet or, cold, over Discover.
	const saveSheet = lazySheet('save', () => import('$lib/client/playlists/SaveSheet.svelte'));
	const saving = $derived(page.state.sheet === 'save' ? page.state.song : undefined);
	$effect(() => {
		if (saving) void saveSheet.load();
	});
	// G-16: Add all, a sheet on G-13's own URL, loaded the first time it opens (AR-08).
	const addAllSheet = lazySheet('add-all', () => import('$lib/client/playlists/AddAllSheet.svelte'));
	const addingAll = $derived(page.state.sheet === 'add-all' ? page.state.playlist : undefined);
	$effect(() => {
		if (addingAll) void addAllSheet.load();
	});

	// G-28: Sing together, and an invite's answer, loaded the first time either opens (AR-08). A cold `/duet/…` renders
	// Discover with the sheet over it (AR-32).
	const duetSheet = lazySheet('duet', () => import('$lib/client/duet/DuetSheet.svelte'));
	const inviteSheet = lazySheet('duet-invite', () => import('$lib/client/duet/DuetInviteSheet.svelte'));
	const duetId = $derived(page.state.sheet === 'duet' ? page.state.song : undefined);
	const invited = $derived(
		page.state.sheet === 'duet-invite' && page.state.song && page.state.invite
			? { song: page.state.song, turn: page.state.invite }
			: undefined
	);
	$effect(() => {
		if (duetId) void duetSheet.load();
		if (invited) void inviteSheet.load();
	});
	// Back's first in-app entry for this tab (#4917).
	afterNavigate(noteEntry);
	// AR-31: a page brought back from the browser's cache asks the guard again (cameBack).
	afterNavigate((nav) => void (cameBack(nav) && invalidateAll()));
	afterNavigate(({ type }) => {
		if (type === 'enter' && page.route.id === '/(client)/duet/[mediaId]' && page.params.mediaId)
			openDuetCold(page.params.mediaId, page.url.searchParams.get('invite'));
	});
	useDuetToasts();
	useLandedUrl();
	useBuildReload();

	// S-10: a full page over this one, a shallow state of its URL (AR-33), loaded the first time it opens (AR-08).
	// Your held pick's "Held" line pushes it (G-20, #5089); D-32's `?state=cantmake` opens it on load.
	const cantMake = lazySheet('cantmake', () => import('$lib/client/cantmake/PartyCantMake.svelte'));
	const cantMakeOpen = $derived(page.state.sheet === 'cantmake');
	// #5515: the Now bar's Singing sheet over this page, a shallow entry of its own (SingingOverlay).
	const singingUp = $derived(!!page.state.singing);
	$effect(() => {
		if (cantMakeOpen) void cantMake.load();
	});
	// D-32's sheet states open on load in a fixture build only (as HubAreas' `feature`).
	afterNavigate(({ type }) => {
		if (type !== 'enter' || typeof __ENCORE_FIXTURES__ === 'undefined' || !__ENCORE_FIXTURES__) return;
		const q = page.url.searchParams;
		const states = q.getAll('state').flatMap((s) => s.split(','));
		if (states.includes('cantmake')) openSheetCold('cantmake');
		// D-32: G-14 and G-16 have no URL of their own, so their fixture states open them on load.
		const list = q.get('list') ?? undefined;
		const song = q.get('song') ?? undefined;
		if (states.includes('new-list'))
			openSheetCold('playlist-name', { ...(list && { playlist: list }), ...(song && { song }) });
		if (states.includes('add-all') && page.params.id) openSheetCold('add-all', { playlist: page.params.id });
	});

	const current = $derived(
		currentPlace({
			pathname: page.url.pathname,
			routeId: page.route.id,
			overlay: !!(page.state.drawer || page.state.sheet)
		})
	);

	// ENC-WIDE-002: wide, the drawer is the side panel, and it is layout state alone, so moving between places (which
	// replaces an overlay's entry) never closes it, however it opened.
	const wide = $derived(layout.size === 'wide');
	const sided = $derived(wide && layout.panelOpen);
	// A drawer entry becomes the panel when it appears on wide (a cold `/now`, a Room sheet's entry) or when the window
	// widens with one up. Only on that change: while × takes the entry back (`history.back()` is async) the entry is
	// still there for a moment, and reading it as "open" then would bring the panel straight back.
	let seen: { wide: boolean; drawer: DrawerPart | undefined } = { wide: false, drawer: undefined };
	$effect(() => {
		const now = { wide, drawer: page.state.drawer };
		const adopt = now.wide && !!now.drawer && (!seen.wide || !seen.drawer);
		seen = now;
		if (adopt)
			untrack(() => {
				layout.drawerAt = now.drawer!;
				layout.panelOpen = true;
			});
	});
	// WIDE decision 9: narrowing with the panel open keeps it open as the drawer, on an entry of its own, unless the
	// drawer's entry is the one already up (the panel came from it).
	$effect(() => {
		if (!wide && layout.panelOpen)
			untrack(() => {
				layout.panelOpen = false;
				if (!page.state.drawer) openDrawer(layout.drawerAt);
			});
	});
	// G-23 (DL-BLD-205): On deck shows only while it has your next turn; otherwise the drawer shows its parts, on the
	// same entry, and Undo brings it back.
	const partOf = (at: DrawerPart): DrawerPart => (at === 'deck' && !deckTurnId() ? 'song' : at);
	// G-23-AT-04: your turn on stage takes On deck's entry for You're up (G-24), as `turn.you-up` does from anywhere.
	$effect(() => {
		const onDeck = wide ? sided && layout.drawerAt === 'deck' : page.state.drawer === 'deck';
		const n = party.now;
		const me = party.me?.singerId;
		if (!onDeck || !n || !me || (n.singer.singerId !== me && n.partner?.singerId !== me)) return;
		if (wide) layout.drawerAt = 'song';
		// This URL's own query goes along, as `/turn` handed it over (a fixture build's `?at=`).
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()'s path plus this URL's own query
		void goto(`${resolve('/turn')}${page.url.search}`, { replaceState: true });
	});
</script>

<svelte:window onpageshow={(e) => void (cameBack(e) && invalidateAll())} />

{#snippet card()}<div data-region="song-card"><PartyNowCard /></div>{/snippet}
{#snippet line()}<PartyLine />{/snippet}
{#snippet room()}<PartyRoom />{/snippet}
{#snippet deck()}<PartyDeck />{/snippet}
{#snippet dockBar()}
	<!-- #5615: the Singing overlay stops above the tabs, so they stay live under it; only the pill it covers is inert. -->
	<div class="dock" class:sided={sided} data-region="nowbar" data-sided={sided || undefined}>
		<PartyNowBar tab={current} />
	</div>
{/snippet}

<EncShell toaster="dock">
	<!-- S-09: while the box is starting (the layout's load, or the socket's answer mid-session: AT-11), the waiting
	  screen in the page's place, with no Now bar or drawer. -->
	{#if data.starting || party.starting}
		<WakingRoom />
	{:else}
		<!-- G-19 §6 (#4963): wide, the rail comes first in DOM order, so the dock it's in goes before the page; both
		  are fixed there, so nothing moves on screen. Phone and tablet keep the page first. -->
		{#if wide}{@render dockBar()}{/if}
		<!-- S-10 and the Singing overlay cover the page, so the page leaves the tab order while they show. -->
		<div class="page" class:sided={sided} inert={cantMakeOpen || singingUp}>{@render children()}</div>
		{#if !wide}{@render dockBar()}{/if}
		{#if wide}
			<SidePanel
				open={sided}
				at={partOf(layout.drawerAt)}
				onclose={closePanel}
				card={card}
				line={line}
				room={room}
				deck={deck}
			/>
			<!-- H-05: a cold `/now?room=1` on wide is the Room sheet over the page, the panel closed, as the prototype's
			  `#room` (#3522). -->
			{#if !sided}<PartyRoom row={false} />{/if}
		{:else}
			<NowDrawer
				open={!!page.state.drawer}
				at={partOf(page.state.drawer ?? 'song')}
				onclose={closeOverlay}
				pull={nowPull}
				card={card}
				line={line}
				room={room}
				deck={deck}
			/>
		{/if}
		{#if songSheet.component && songId}
			{#key songId}<songSheet.component id={songId} onclose={closeOverlay} />{/key}
		{/if}
		{#if duetSheet.component && duetId}
			{#key duetId}<duetSheet.component id={duetId} onclose={closeOverlay} />{/key}
		{/if}
		{#if inviteSheet.component && invited}
			{#key invited.turn}<inviteSheet.component id={invited.song} invite={invited.turn} onclose={closeOverlay} />{/key}
		{/if}
		<PartyBecomeHost />
		<PartyTakeHost />
		<PartyLocked />
		<PartyAddScreen />
		{#if cantMake.component && cantMakeOpen}<cantMake.component onclose={closeOverlay} />{/if}
		<SingingOverlay />
	{/if}
	<!-- Over the Singing overlay, Report is the overlay's own (with the lyric line it was opened on). -->
	{#if reportSheet.component && reportId && !singingUp}
		{#key reportId}<reportSheet.component id={reportId} onclose={closeOverlay} />{/key}
	{/if}
	{#if nameSheet.component && naming}
		<nameSheet.component
			id={page.state.playlist}
			song={page.state.song}
			saveCold={!!page.state.saveCold}
			onclose={closeOverlay}
		/>
	{/if}
	{#if saveSheet.component && saving}
		{#key saving}<saveSheet.component id={saving} onclose={closeOverlay} />{/key}
	{/if}
	{#if addAllSheet.component && addingAll}
		{#key addingAll}<addAllSheet.component id={addingAll} onclose={closeOverlay} />{/key}
	{/if}
</EncShell>

<style>
	/* The page ends above the bar: NowBar publishes its height, 0 while the keyboard hides it (C-NOW-02). */
	.page {
		padding-bottom: var(--dock-h, 0rem);
	}
	/* Under every sheet and the drawer (BottomSheet sits at 50), which cover it on phone and tablet (G-19 §5). */
	.dock {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 40;
	}
	/* The page ends at the bar, as the prototype's column does (#2925): the bar's open insets show the screen's own
	   ground, which fades with the phase, never the page scrolling under it. Wide keeps the docked strip's own look. */
	@media (width < 64em) {
		.dock {
			background: var(--enc-phase-bg);
		}
	}
	/* Wide (ENC-WIDE-001): the rail on the left, and the strip along the bottom of the page column only, so the rail
	   keeps its full height. No rail (while you sing), no room for one. 130 % text: the icon rail grows with its labels. */
	/* The toaster too (EncShell's, outside .page): a wide toast starts at the rail's edge (ENC-WIDE-003). */
	@media (width >= 64em) {
		.page,
		.dock,
		:global(.enc-toaster),
		:global([data-region='cantmake']),
		:global([data-region='singing-clip']) {
			--enc-rail-w: var(--enc-size-rail);
		}
		/* Either order (#4963): the server draws the dock after the page, as it doesn't know the width; the client moves
		   it first once it's wide. Padding only one of them shifts the page on hydration (#2728). */
		.dock:has(:global([data-region='nav'])) ~ .page,
		.page:has(~ .dock :global([data-region='nav'])) {
			padding-left: var(--enc-rail-w);
		}
		/* S-10 and the Singing overlay cover the page column, beside the rail as the page is (#5615). */
		.dock:has(:global([data-region='nav'])) ~ :global(:is([data-region='cantmake'], [data-region='singing-clip'])) {
			left: var(--enc-rail-w);
		}
		.dock:has(:global([data-region='nav'])) {
			left: var(--enc-rail-w);
		}
		/* The side panel open: the page column and the strip end at its edge. */
		.page.sided {
			padding-right: var(--enc-size-panel);
		}
		.dock.sided {
			right: var(--enc-size-panel);
		}
	}
	@media (width >= 64em) and (width < 80em) {
		.page,
		.dock,
		:global(.enc-toaster),
		:global([data-region='cantmake']),
		:global([data-region='singing-clip']) {
			--enc-rail-w: var(--enc-size-rail-icon);
		}
		:global(html[data-text='130']) .page,
		:global(html[data-text='130']) .dock,
		:global(html[data-text='130'] .enc-toaster),
		:global(html[data-text='130'] [data-region='cantmake']),
		:global(html[data-text='130'] [data-region='singing-clip']) {
			--enc-rail-w: calc(var(--enc-size-rail-icon) * 1.3);
		}
	}
</style>
