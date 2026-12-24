<!-- (client) (01 §3, AR-09): the shell, the shared PartyClient, the banner slot, the Toaster, the Now bar (G-18) with
  the app navigation (G-19), and the drawer it opens with the song card and its reactions (G-27) over The line (G-20).
  The room controls (H-05) are the card's playback row and the Room row and sheet. ENC-NGF-001: under
  breakpoint.tablet the page, bar and drawer are PhoneShell; from it, WideShell's canvas (ENC-NGW-001), where the drawer
  is the Line pane and the side panel (ENC-WIDE-002). This hub keeps what both share. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import '../../phone.css';
	import '$lib/client/shell/shell.css';
	import { page } from '$app/state';
	import EncShell from '$lib/client/shell/EncShell.svelte';
	import PhoneShell from '$lib/client/shell/PhoneShell.svelte';
	import WideShell from '$lib/client/shell/WideShell.svelte';
	import PartyNowCard from '$lib/client/drawer/PartyNowCard.svelte';
	import PartyLine from '$lib/client/drawer/PartyLine.svelte';
	import PartyRoom from '$lib/client/drawer/PartyRoom.svelte';
	import PartyDeck, { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import { partShown, type DrawerPart } from '$lib/client/drawer/snaps';
	import PartyBecomeHost from '$lib/client/host/PartyBecomeHost.svelte';
	import PartyTakeHost from '$lib/client/host/PartyTakeHost.svelte';
	import PartyLocked from '$lib/client/host/PartyLocked.svelte';
	import PartyAddScreen from '$lib/client/room/PartyAddScreen.svelte';
	import { untrack } from 'svelte';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		closeOverlay,
		openDrawer,
		openDuetCold,
		openSheetCold,
		useLandedUrl
	} from '$lib/client/shell/history.svelte';
	import { useBuildReload } from '$lib/client/shell/build-reload';
	import { usePushTransition } from '$lib/client/shell/push/push';
	import { cameBack, noteEntry } from '$lib/client/shell/back';
	import { useDuetToasts } from '$lib/client/duet/duet-toasts.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { currentPlace, type Place } from '$lib/client/nav/place';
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
	// ENC-NGF-003: a `data-push` link's page slides in, and Back takes it out.
	usePushTransition();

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

	// ENC-NGSH-001 (AT-SH-02): Profile and its pages keep the tab that was lit when they were pushed.
	let lit: Place | null = null;
	const current = $derived.by(() => {
		const place = currentPlace(
			{ pathname: page.url.pathname, routeId: page.route.id, overlay: !!(page.state.drawer || page.state.sheet) },
			lit
		);
		lit = place;
		return place;
	});

	// ENC-WIDE-002: wide, the drawer is the side panel, and it is layout state alone, so moving between places (which
	// replaces an overlay's entry) never closes it, however it opened.
	// ENC-NGW-001: "wide" here is the canvas, from breakpoint.tablet up (AT-W-35).
	const wide = $derived(layout.canvas);
	const sided = $derived(wide && layout.panelOpen);
	// Crossing 37.5em remounts the page column, which drops its scroll (a tablet's rotate): carry it across. The phone
	// scrolls the window; the canvas, its centre column.
	// Named by which shell, not found in the DOM: mid-swap the old canvas can still be there.
	const scroller = (canvas: boolean): Element | null =>
		canvas
			? document.querySelector('.enc-canvas > .enc-shell-page')
			: (document.scrollingElement ?? document.documentElement);
	// By the swap the old place is already lost (the reflow clamps the window's scroll, and the centre column stops
	// scrolling as its media query lapses), so keep it from the last scroll, as of the resize that crosses: a frame's
	// resize event comes before its scroll events and its media query changes.
	let lastY = 0;
	let swapY = 0;
	$effect(() => {
		const onScroll = (e: Event) => {
			const el = e.target === document ? scroller(false) : e.target;
			if (el === scroller(layout.canvas)) lastY = (el as Element).scrollTop;
		};
		const onResize = () => (swapY = lastY);
		addEventListener('scroll', onScroll, { capture: true, passive: true });
		addEventListener('resize', onResize);
		return () => {
			removeEventListener('scroll', onScroll, { capture: true });
			removeEventListener('resize', onResize);
		};
	});
	let shellWide: boolean | undefined;
	$effect(() => {
		// The new page's content lands a frame or so after the swap: wait (10 frames at most) until it is tall enough.
		const put = (canvas: boolean, y: number, frames: number): unknown => {
			const el = scroller(canvas);
			const short = !el || el.scrollHeight < y + el.clientHeight;
			if (frames && short) return requestAnimationFrame(() => put(canvas, y, frames - 1));
			if (el) el.scrollTop = y;
		};
		if (wide !== shellWide && shellWide !== undefined) put(wide, swapY, 10);
		shellWide = wide;
	});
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
	const partOf = (at: DrawerPart): DrawerPart => partShown(at, deckTurnId());
	// G-23-AT-04: your turn on stage takes On deck's entry for You're up (G-24), as `turn.you-up` does from anywhere.
	// On the canvas the band is You're up (ENC-NGW-004): the panel shows the song, and the page stays.
	$effect(() => {
		const onDeck = wide ? sided && layout.drawerAt === 'deck' : page.state.drawer === 'deck';
		const n = party.now;
		const me = party.me?.singerId;
		if (!onDeck || !n || !me || (n.singer.singerId !== me && n.partner?.singerId !== me)) return;
		if (wide) return void (layout.drawerAt = 'song');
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

<EncShell toaster="canvas">
	<!-- S-09: while the box is starting (the layout's load, or the socket's answer mid-session: AT-11), the waiting
	  screen in the page's place, with no Now bar or drawer. -->
	{#if data.starting || party.starting}
		<WakingRoom />
	{:else}
		<!-- ENC-NGF-001: one shell or the other, by width. Crossing 64em swaps them and keeps the route, the party and
		  the drawer's place (the effects above). -->
		{#if wide}
			<WideShell
				tab={current}
				inert={cantMakeOpen || singingUp}
				partOf={partOf}
				card={card}
				line={line}
				room={room}
				deck={deck}>{@render children()}</WideShell
			>
		{:else}
			<PhoneShell
				tab={current}
				inert={cantMakeOpen || singingUp}
				partOf={partOf}
				card={card}
				line={line}
				room={room}
				deck={deck}>{@render children()}</PhoneShell
			>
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
