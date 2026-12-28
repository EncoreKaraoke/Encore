<!-- G-05 Discover (home): songs before anyone types. The pin (search door, your chip), the heading and the night's
  status line, the last-call line, then the server's shelves in its order, the host's crates and your playlists (no
  first-time hint, #5195). The lists stream in under S-04's Loading. Add is one `line.add` through the ops queue (D-04), so it
  queues offline (AR-23) and its toast names your place once the server has it.
  Surprise me in the heading row opens G-11's sheet; a card's body opens G-10's.
  G-21's swap plate shows while a pick is being swapped; leaving Discover or opening the drawer ends it. The lead crate
  shelf's ⋯ and the More crates row's ⋯ feature a crate on every phone (H-10).
  G-25's turn swap has its own plate, whose Cancel goes back to the turn. On the phone both are one slim line in the
  hero instead (ENC-NGRM-003). See all links to G-07 and G-09, crate tiles
  to G-08's route; your playlists are G-12's lines, with See all and New playlist (G-14). On the canvas each shelf is
  an EncRail, and Surprise me's pick and the plates sit under the search row (ENC-NGW-006). -->
<script lang="ts">
	import { afterNavigate, goto, invalidate, invalidateAll } from '$app/navigation';
	import { focusOnArrival } from '$lib/client/shell/focus';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onDestroy, tick, untrack } from 'svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { closeOverlay, openPlaylistName, openSheetCold, openSongSheet } from '$lib/client/shell/history.svelte';
	import PlaylistLine from '$lib/client/playlists/PlaylistLine.svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { CrateSummary, ShelfId } from '$lib/party/phone-view';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { cancelPlate, cancelSwap, swapping } from '$lib/client/songs/swap.svelte';
	import { screenBanner } from '$lib/client/shell/screen-banner';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SearchField from '$lib/components/enc/search/SearchField.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import type { PersonView } from '$lib/party/types';
	import Shelf from '$lib/components/enc/shelf/Shelf.svelte';
	import ShelfError from '$lib/components/enc/shelf/ShelfError.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { device } from '$lib/client/device.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import BrowseTile from '$lib/components/enc/browse-tile/BrowseTile.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import More from '$lib/components/enc/icons/More.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import { featureCrate } from '$lib/client/crate/feature';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import ShelfMenu from './ShelfMenu.svelte';
	import YoursDoors from '$lib/client/wide/YoursDoors.svelte';
	import SurpriseInPlace from '$lib/client/wide/SurpriseInPlace.svelte';
	import EncHero from '$lib/components/enc/hero/EncHero.svelte';
	import TabHeader from '$lib/client/nav/TabHeader.svelte';
	import { SEP } from '$lib/text/dots';
	import {
		DISCOVER_LISTS,
		discoverBlocks,
		leadOf,
		moreCratesOf,
		moreCratesTitle,
		shownSongs,
		songsLeft,
		type DiscoverFirst,
		type DiscoverLists
	} from './discover';
	import { songViewOf } from '$lib/party/song-view';

	// `cold`: the page was loaded at a sheet's own URL (`/surprise`), so that sheet opens over it in place (AR-32).
	// `first`: the heading's facts, with the page (p22), until the socket's room has them.
	let { lists, first, cold }: { lists: Promise<DiscoverLists>; first: DiscoverFirst; cold?: 'surprise' } = $props();

	// G-11 Surprise me, loaded only when it opens (AR-08).
	const surprise = lazySheet('surprise', () => import('$lib/client/surprise/SurpriseSheet.svelte'));
	$effect(() => {
		if (cold) void surprise.load().then((c) => c && openSheetCold(cold));
	});
	const surpriseOpen = $derived(page.state.sheet === 'surprise');

	// The streamed lists: S-04's Loading shows the skeletons while they're on the way. A refetch keeps the shelves on
	// screen until the new ones arrive, so the page never blanks or jumps (G-05 §11); only the error line gives way.
	let loaded = $state<DiscoverLists | null>(null);
	$effect(() => {
		const p = lists;
		if (!untrack(() => loaded?.shelves)) loaded = null;
		void p.then((l) => {
			if (p === lists) loaded = l;
		});
	});

	// D-09, D-10: the lead crate follows the night's phase and the host's featured crate, so either changing refetches
	// the lists (the server reads the room's phase).
	let roomKey: string | null = null;
	// `invalidate` drops `page.state`, which would close a sheet or the drawer open over Discover and lose what was in
	// it (G-28's unsent pick). So the refetch waits until no overlay is up, then runs once.
	let pending = $state(false);
	const overlay = $derived(Object.keys(page.state).length > 0);
	function refetch(): void {
		pending = false;
		void invalidate(DISCOVER_LISTS);
	}
	$effect(() => {
		if (!party.room) return;
		const key = `${party.room.phase}|${party.room.featuredCrateId ?? ''}`;
		if (roomKey !== null && roomKey !== key) pending = true;
		roomKey = key;
	});
	$effect(() => {
		if (pending && !overlay) refetch();
	});

	// Back to Discover puts focus on the link that left it (G-08-AT-03), once the lists are in again. The route's
	// snapshot keeps the link's href across the history entry.
	let lastLink: string | null = null;
	let returnTo = $state<string | null>(null);
	// The route's snapshot calls these through `bind:this`, which knip does not see.
	/** @knipignore */
	export const capture = (): string | null => lastLink;
	/** @knipignore */
	export function restore(href: string | null): void {
		returnTo = href;
	}
	$effect(() => {
		const href = returnTo;
		if (!loaded || !href) return;
		void tick().then(() => {
			const links = document.querySelectorAll<HTMLAnchorElement>('[data-region="discover"] a[href]');
			[...links].find((a) => a.getAttribute('href') === href)?.focus();
			returnTo = null;
		});
	});
	// G-05 §6: a guest who just joined lands on the heading. Other arrivals keep theirs (Back above, the tab bar's own).
	afterNavigate((nav) => {
		if (nav.from?.url.pathname.startsWith(resolve('/join'))) void focusOnArrival(nav);
	});
	function noteLink(e: MouseEvent | KeyboardEvent) {
		const a = (e.target as Element | null)?.closest?.('a[href]');
		if (a) lastLink = a.getAttribute('href');
	}

	const d = t.discover;
	// S-01 §3: the shell's connection banner, drawn here under the heading (OWN_BANNER), not above the page.
	const ownBanner = screenBanner();
	const banner = $derived(ownBanner());
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const name = $derived(me?.firstName || first.name || d.friend);
	// Until the room arrives, an unseen chip with the page's name holds the avatar's box, so the ⚙ before it doesn't
	// move on a cold load (p22). Only its width matters, so the rest is any person's.
	const heldChip = $derived<PersonView | null>(
		first.you === null
			? null
			: {
					id: '',
					name: first.you,
					firstName: first.name ?? first.you,
					slot: 1,
					here: true,
					away: false,
					isHost: false,
					joinedAt: '',
					sungTonight: 0
				}
	);
	// R5-11: who is singing is on the Now bar, so the line only counts the room.
	const status = $derived(d.status(party.here.length));
	const phase = $derived(party.room?.phase ?? first.phase);
	const left = $derived(songsLeft(party.lineOrder.length, !!party.now));
	// The crate leading Discover, and the rest for "More crates" (the lead one isn't shown twice).
	const lead = $derived(loaded ? leadOf(loaded, phase) : undefined);
	const moreCrates = $derived(moreCratesOf(loaded?.crates ?? [], lead));
	// What Surprise me's offline Another picks from, and leaves out (G-11 §7).
	const readyTonight = $derived(loaded?.shelves?.find((s) => s.id === 'ready-tonight')?.songs ?? []);
	const sungTonight = $derived(loaded?.shelves?.find((s) => s.id === 'sung-tonight')?.songs.map((s) => s.id) ?? []);
	// The canvas's Playlists door: the first four songs across your playlists.
	const playlistArt = $derived(
		(loaded?.playlists ?? [])
			.flatMap((pl) => pl.preview)
			.slice(0, 4)
			.map(songViewOf)
	);
	const blocks = $derived(
		loaded?.shelves
			? discoverBlocks(loaded.shelves, moreCrates.length > 0, !!loaded.playlists?.length, (id) =>
					device.hiddenShelves.has(id)
				)
			: []
	);
	// AT-W-30: the canvas's home has no cog; its shelf options are Home shelves, in Profile.
	const cog = $derived(!layout.canvas);

	// H-10 §3 (a): which crate ⋯ is open, the lead shelf's or More crates'. Closing gives focus back to its ⋯ (§6).
	let menuAt = $state<'lead' | 'more' | null>(null);
	const cratesLocked = $derived(party.me?.capabilities.crates === 'locked');
	const offline = $derived(party.connection !== 'online');
	function closeMenu(): void {
		const at = menuAt;
		menuAt = null;
		if (at) document.querySelector<HTMLElement>(`[data-menu-for="${at}"]`)?.focus();
	}
	const feature = (crate: CrateSummary | null) =>
		void featureCrate(crate && { id: crate.id, name: crate.name }, me?.firstName || t.state.someone);

	// G-05 §7: the shared Add (the tick, the toast with your place, Undo). While a pick is being swapped (G-21) it swaps;
	// leaving Discover ends that with no op.
	const songs = new AddSong();
	onDestroy(cancelSwap);
	$effect(() => {
		if (page.state.drawer) untrack(cancelSwap);
	});

	// AT-W-20 (ENC-NGW-006), AT-RM-01 (ENC-NGRM-001): each shelf is the next-gen rail, 3.5 tiles across (on the canvas
	// 4.5 from 34rem, 5.5 from 46rem), repeats and all, its tiles with the corner ＋.
	const shelfLayout = 'enc-rail';
	const greeting = $derived(`${d.titleLead}${d.titleName(name)}${d.titleEnd}`);

	const seeAll: Partial<Record<ShelfId, string>> = {
		'ready-tonight': '/browse/ready',
		'room-loves': '/browse/room',
		'sung-tonight': '/browse/tonight',
		'you-sang-last-time': '/browse/last'
	};
	const shelfCopy = t.shelf as Record<string, { title: string; caption?: string } | undefined>;
	const TILE_COLOURS = ['cheer', 'primary', 'add', 'late'] as const;
</script>

{#snippet moreButton(at: 'lead' | 'more', title: string)}
	<button
		type="button"
		class="more"
		data-menu-for={at}
		aria-label={t.crate.menu.more(title)}
		aria-haspopup="menu"
		aria-expanded={menuAt === at}
		onclick={() => (menuAt === at ? closeMenu() : (menuAt = at))}><More aria-hidden="true" /></button
	>
{/snippet}

{#snippet menuOf(crates: CrateSummary[])}
	<ShelfMenu
		crates={crates}
		featuredId={party.room?.featuredCrateId ?? null}
		locked={cratesLocked}
		offline={offline}
		onfeature={feature}
		onlocked={() => openLocked('crates')}
		onclose={closeMenu}
	/>
{/snippet}

{#snippet leadMenu()}{@render moreButton('lead', lead?.name ?? '')}{/snippet}
{#snippet leadPanel()}{#if lead}{@render menuOf([lead])}{/if}{/snippet}

{#snippet playlistsRail()}
	<!-- G-05 §3.10: the first 3 of your playlists as G-12's lines, its See all, and New playlist (G-14, online only). -->
	<section class="playlists" data-region="playlists">
		<div class="lbl">
			<h2>{t.playlist.list.title}</h2>
			<span class="acts">
				<a href={resolve('/playlists')}>{d.seeAll}</a>
				<Button variant="quiet" size="mini" offline={offline} onclick={() => openPlaylistName()}
					>{t.playlist.list.new}</Button
				>
			</span>
		</div>
		<ul>
			{#each (loaded?.playlists ?? []).slice(0, 3) as pl (pl.id)}
				<li><PlaylistLine playlist={pl} href={resolve('/(client)/playlists/[id]', { id: pl.id })} /></li>
			{/each}
		</ul>
	</section>
{/snippet}

{#snippet crateTiles(crates: CrateSummary[])}
	<section class="crates" data-region="crate-tiles">
		<div class="lbl">
			<h2>{moreCratesTitle(crates, (id) => party.people.get(id)?.firstName)}</h2>
			<span class="acts">
				<a href={resolve('/crates')}>{d.seeAll}</a>
				{#if cog}
					{@render moreButton(
						'more',
						moreCratesTitle(crates, (id) => party.people.get(id)?.firstName)
					)}
				{/if}
			</span>
		</div>
		{#if menuAt === 'more'}{@render menuOf(crates)}{/if}
		<ul>
			{#each crates as crate, i (crate.id)}
				<li>
					<BrowseTile
						href={`/crates/${crate.id}`}
						label={crate.name}
						caption={d.crateReady(crate.readyNow)}
						icon={crate.featured ? Star : Host}
						colour={TILE_COLOURS[i % TILE_COLOURS.length]!}
					/>
				</li>
			{/each}
		</ul>
	</section>
{/snippet}

{#snippet plates()}
	<!-- The plates under the heading (on the canvas under the search row, AT-W-21), in the prototype's order: the swap,
	  then last call. -->
	{#if (swapping.at && layout.canvas) || party.room?.lastCall}
		<div data-region="discover-plates">
			{#if swapping.at && layout.canvas}
				<!-- No status role (G-05, as G-22's hint): it is drawn with its text, so it was never announced, and as a
				  region it wrapped its Cancel button. -->
				<div class="plate" data-region="swap-plate">
					<Restart aria-hidden="true" />
					{#if swapping.at.fromTurn}
						<p><b>{d.turnSwapPlate}</b></p>
					{:else}
						<p>{d.swapPlateLead}<b>{swapping.at.title}</b></p>
					{/if}
					<button type="button" class="lnk" onclick={cancelPlate}>{t.state.cancel}</button>
				</div>
			{/if}
			{#if party.room?.lastCall}
				<!-- No status role (the prototype's has one): it is drawn with its text, so it isn't announced as it
				  appears, and as a region its count would be read again after every song. -->
				<p class="lastcall">
					<Moon aria-hidden="true" /><span
						><b>{d.lastCallLead}</b>{d.lastCall(left)}<span class="lcx">{d.lastCallTonight}</span></span
					>
				</p>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet gear()}
	<!-- ENC-NGSET-003 (AT-SET-08, AT-SET-11): the Room tab's ⚙ pushes Room settings, for the host and guests alike. -->
	<a class="gear" href={resolve('/room')} data-push aria-label={t.room.hub.title}
		><Settings aria-hidden="true" /><span class="gear-word">{t.nav.room}</span></a
	>
{/snippet}

<main class="discover" class:phone={!layout.canvas} data-region="discover" onclickcapture={noteLink}>
	{#if !layout.canvas}
		<!-- ENC-NGRM-001 (AT-RM-01, NG-038): hero B with the fade, the greeting with ⚙ Room and the avatar, the night's
		  phase and head count as one line, then Surprise me as the hero's own row. Search is a tab, so no door here. -->
		<div class="rhero">
			<EncHero>
				<div class="hero" data-region="room-hero">
					<TabHeader title={greeting} actions={gear} held={heldChip} />
					<p class="mut" data-region="discover-status">
						<!-- #4918: the headcount comes with the socket's snapshot, so it waits for it rather than read "0 here". -->
						<span class="ph" data-phase={phase}>{d.sign[phase]}</span>{#if party.room}{SEP}<span class="live"
								>{status}</span
							>{/if}
					</p>
					{#if swapping.at}
						<!-- ENC-NGRM-003 (AT-RM-06; room.md room-swap, room-turnswap): swap mode as one slim line, its way out
						  at the end. A turn swap's goes Back to the turn. -->
						<p class="swapline" data-region="swap-plate">
							<span
								>{#if swapping.at.fromTurn}{d.turnSwapLine}{:else}{d.swapLineLead}<b>{swapping.at.title}</b>{/if}</span
							><button type="button" class="lnk" onclick={cancelPlate}
								>{swapping.at.fromTurn ? t.nav.back : t.state.cancel}</button
							>
						</p>
					{/if}
					{#if first.surprise}
						<button
							type="button"
							class="bh-in"
							data-region="room-surprise"
							aria-label={d.surpriseLabel}
							onclick={() => void surprise.open('/surprise')}
							><span class="bh-t">{t.surprise.label}</span><svg
								class="gift"
								viewBox="0 0 120 100"
								aria-hidden="true"
								focusable="false"
								><rect x="12" y="34" width="96" height="16" rx="3" /><path d="M60 34v16" /><path
									d="M60 34c-14-16-30-8-18 0M60 34c14-16 30-8 18 0"
								/><rect x="18" y="50" width="84" height="44" rx="3" /><path d="M60 50v44" /><path
									d="M20 18l6 6M98 14l-5 7M10 44l7-2M110 40l-7-1M34 8l1 7M84 6l-2 7"
								/></svg
							></button
						>
					{/if}
				</div>
			</EncHero>
			{#if banner && connectionBanner.showFor !== 'none'}
				<div class="anchor"><div class="float" data-region="discover-float">{@render banner()}</div></div>
			{/if}
		</div>
	{:else}
		<div class="pin" data-region="discover-pin">
			<div class="door">
				<SearchField
					value=""
					mode="door"
					placeholder={t.browse.search}
					clearLabel={t.search.clear}
					oninput={() => {}}
					onclear={() => {}}
					ondoor={() => void goto(resolve('/search'))}
				/>
			</div>
			{@render gear()}
			{#if me}
				<!-- ENC-NGSH-001 (AT-SH-02): the Room tab's avatar pushes Profile. -->
				<a class="you" href={resolve('/profile')} data-push aria-label={t.nav.profile}>
					<SingerChip person={me} size="md" />
				</a>
			{:else if heldChip}
				<span class="you held" aria-hidden="true"><SingerChip person={heldChip} size="md" /></span>
			{/if}
		</div>
	{/if}

	<div class="bd">
		{#if layout.canvas}
			{#if surpriseOpen}<SurpriseInPlace cached={readyTonight} sung={sungTonight} onclose={closeOverlay} />{/if}
			{@render plates()}
			<YoursDoors playlists={loaded?.playlists?.length ?? null} songs={playlistArt} />
			<div class="head" data-region="discover-head">
				<!-- R4A-03: one heading row with Surprise me in it, so the first shelf stays above the fold. -->
				<div class="top" data-region="discover-title">
					<h1 tabindex="-1">{d.titleLead}<span class="nm">{d.titleName(name)}</span>{d.titleEnd}</h1>
					<!-- Only when enough songs qualify (D-36), known with the page, so it never flashes and goes. It shows
					  while the lists load too, as the prototype's does (app.js:343): the sheet gets its own pick when none
					  is cached. -->
					{#if first.surprise}
						<Button
							variant="quiet"
							size="tap"
							class="surp"
							aria-label={d.surpriseLabel}
							onclick={() => void surprise.open('/surprise')}
							><Star aria-hidden="true" /><span class="surp-word">{t.surprise.label}</span></Button
						>
					{/if}
				</div>
				<p class="status">
					<span class="sign" data-phase={phase}>{d.sign[phase]}</span>
					<!-- #4918: the headcount comes with the socket's snapshot, so it waits for it rather than read "0 here". -->
					{#if party.room}<span class="live"><i aria-hidden="true"></i>{status}</span>{/if}
				</p>
				<!-- #5854 (owner): S-01's banner floats over the content under the heading, so it moves nothing as it
				  comes and goes. -->
				{#if banner && connectionBanner.showFor !== 'none'}
					<div class="float" data-region="discover-float">{@render banner()}</div>
				{/if}
			</div>
		{:else}
			{@render plates()}
		{/if}

		<!-- S-04 §3: the skeleton shelves in the loaded ones' shape; the canvas's are 4 rail tiles (r6 spot-loading). -->
		<Loading pending={!loaded} label={t.state.loading.ideas} shape="shelf" groups={3} layout={shelfLayout} count={4}>
			{#if loaded}
				<!-- G-05 §5: the shelves come in one answer, the lead crate with them, so the error line stands alone: nothing
				  under it (app.js:360). -->
				{#if !loaded.shelves}<ShelfError
						message={t.discover.error}
						retry={t.state.tryAgain}
						onretry={() => void invalidateAll()}
					/>{:else}
					{#each blocks as block (block.kind === 'shelf' ? block.shelf.id : block.kind)}
						{#if block.kind === 'crates'}
							{@render crateTiles(moreCrates)}
						{:else if block.kind === 'playlists'}
							{@render playlistsRail()}
						{:else}
							{@const shelf = block.shelf}
							{@const copy = shelfCopy[shelf.id]}
							{@const isLead = shelf.id === 'featured-crate'}
							{@const by = isLead && lead?.by && party.people.get(lead.by.singerId)?.firstName}
							{@const href = !shelf.seeAll ? undefined : isLead ? lead && `/crates/${lead.id}` : seeAll[shelf.id]}
							<Shelf
								id={shelf.id}
								title={copy?.title ?? shelf.title}
								caption={by ? t.chips.tag.pickedBy(by) : (copy?.caption ?? shelf.caption)}
								captionIcon={isLead ? (lead && !lead.featured ? Host : Star) : undefined}
								songs={shownSongs(shelf).map(songViewOf)}
								seeAll={href ? { href, label: t.discover.seeAll } : undefined}
								layout={shelfLayout}
								menu={cog && isLead && lead ? leadMenu : undefined}
								panel={cog && isLead && lead && menuAt === 'lead' ? leadPanel : undefined}
							>
								{#snippet card(song)}
									<SongCard
										song={song}
										layout="tile"
										added={songs.added.has(song.id)}
										mine={songs.mine.has(song.id)}
										onopen={(id) => openSongSheet(id)}
										onadd={() => songs.add(song)}
										onmine={() => songs.dup()}
									/>
								{/snippet}
							</Shelf>
						{/if}
					{/each}
				{/if}
			{/if}
		</Loading>
	</div>
</main>

{#if surprise.component && surpriseOpen && !layout.canvas}
	<surprise.component open cached={readyTonight} sung={sungTonight} onclose={closeOverlay} />
{/if}

<style>
	/* One column no wider than the screen: an auto column would grow to the shelves' min-content (#5187). */
	.discover {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	/* ENC-NGRM-001 hero B (proto.css `.bhero`, wf.css `.bh-in`): EncHero bleeds out through this inset. */
	.rhero {
		position: relative;
		padding-inline: var(--enc-space-base);
	}
	/* One column the screen's width: an auto track would grow to Surprise me's word and gift and push ⚙ off screen. */
	.hero {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.hero :global(.tabhead h1) {
		font-size: var(--enc-font-size-phone-title);
	}
	/* No pull-up: it would sit over the bottom of the ⚙'s and the avatar's 44 px targets. */
	.hero > .mut {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* ENC-NGRM-003: the swap line (proto `.strip`), the text then its link at the end. It wraps as the plate does. */
	.swapline {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--enc-space-sm);
		margin: var(--enc-space-sm) 0 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-primary);
	}
	.swapline > span {
		flex: 1 1 min-content;
		min-width: 0;
		overflow-wrap: break-word;
	}
	/* The ⚙ Room pill (proto.css `.head .ib`). */
	.phone .gear {
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-base);
		font-weight: var(--enc-font-weight-regular);
		font-size: var(--enc-font-size-phone-small);
	}
	.phone .gear :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* Surprise me, the hero's own row: the word in pink neon, the gift drawn after it. */
	.bh-in {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-tap);
		margin-top: var(--enc-space-sm);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.bh-t {
		flex: 1;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
		font-weight: var(--enc-font-weight-black);
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-snug);
		color: var(--enc-color-accent-primary-tube);
		text-shadow: 0 0 var(--enc-glow-blur-text) var(--enc-color-accent-primary);
	}
	.gift {
		flex: none;
		width: 6rem;
		height: 5rem;
		overflow: visible;
		fill: none;
		stroke: var(--enc-color-accent-primary-tube);
		stroke-width: 2.5;
		stroke-linecap: round;
		stroke-linejoin: round;
		filter: drop-shadow(0 0 var(--enc-glow-blur-tube) var(--enc-color-accent-primary));
	}
	.anchor {
		position: relative;
		margin-inline: var(--enc-space-base);
	}
	.anchor > .float {
		top: 0;
	}
	/* The shelves' heads as the prototype's labels: small caps, quiet. */
	.phone .bd :global([data-shelf] h2),
	.phone .crates h2,
	.phone .playlists h2 {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	/* The pin stays while the page scrolls under it (G-05 §3). */
	.pin {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-sm);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-glass);
		backdrop-filter: blur(var(--enc-glow-blur-glass));
	}
	.door {
		flex: 1;
		min-width: 0;
	}
	/* The ⚙ Room door (the mock's `.ib`): icon and word, a tap high and at least a tap wide. */
	.gear {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-2xs);
		min-width: var(--enc-size-tap);
		min-height: var(--enc-size-tap);
		padding-inline: var(--enc-space-xs);
		text-decoration: none;
		color: inherit;
		font-weight: var(--enc-font-weight-bold);
	}
	/* At least a tap wide too: at 320 the name hides and the avatar alone is under 44 (DS-05). */
	.you {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--enc-size-tap);
		min-height: var(--enc-size-tap);
		text-decoration: none;
		color: inherit;
	}
	.held {
		visibility: hidden;
	}
	/* The chip is the tap target's full height, its ring drawn round all 48 px (app.js's `.pin .singer` button). */
	.you > :global(.chip) {
		min-height: var(--enc-size-tap);
	}
	/* A size container, as other parts' unnamed `@container` queries may resolve to it. */
	.discover {
		container-type: inline-size;
	}
	.bd {
		display: grid;
		/* One column no wider than the phone, so a rail of crates scrolls in it, never widens the page. */
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	/* A tablet centres the page two phones wide (G-05 §3, app.js `.pin`/`.bd` over 37.5em). */
	@media (width >= 37.5em) {
		.pin,
		.bd {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 2) / 2);
		}
	}
	/* The status row sits md closer than the page's lg, by the prototype's own means (app.js `.chiprow.dhd`'s
	   margin-top), so it lands on the same subpixel and the plates under it start on the prototype's row. */
	.head {
		position: relative;
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* Out of the flow, a gap under the heading, over the plates and shelves below. */
	.float {
		position: absolute;
		top: calc(100% + var(--enc-space-lg));
		inset-inline: 0;
		z-index: 2;
		/* ENC-NGSH-004: S-01 is one slim line now, with no plate of its own; floating over the shelves, it keeps a
		   raised ground so its words stay legible over the tiles. */
		padding-inline: var(--enc-space-md) var(--enc-space-xs);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-raised);
		box-shadow: var(--enc-depth-toast);
	}
	.head > .status {
		margin-top: calc(var(--enc-space-md) * -1);
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.top h1 {
		flex: 1;
		min-width: 0;
	}
	/* Surprise me: quiet, mini, right-aligned, its star in the cheer accent (G-05 §3.3). */
	.top :global(.surp) {
		flex: none;
		align-self: flex-start;
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		font-size: var(--enc-font-size-phone-small);
	}
	.top :global(.surp svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-cheer);
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		outline: none;
	}
	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The night's word on a backplate in a tube of the phase accent, its glow humming with the phase (G-05 §3.4,
	  app.css `.plate`). */
	.sign {
		position: relative;
		isolation: isolate;
		flex: none;
		display: inline-flex;
		align-items: center;
		padding: var(--enc-space-xs) var(--enc-space-md);
		border: var(--enc-border-tube) solid var(--enc-phase-accent);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-backplate);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-phone-label);
		font-stretch: condensed;
		line-height: 1;
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-primary);
	}
	.sign::after {
		content: '';
		position: absolute;
		inset: calc(var(--enc-border-tube) * -1);
		z-index: -1;
		border-radius: inherit;
		--enc-glow-color: var(--enc-phase-accent);
		box-shadow: var(--enc-glow-sign);
		opacity: var(--enc-phase-glow-strength);
		animation: sign-hum var(--enc-phase-hum) var(--enc-motion-easing-hum) infinite;
	}
	@keyframes sign-hum {
		0%,
		100% {
			opacity: calc(var(--enc-glow-opacity-rest) * var(--enc-phase-glow-strength));
		}
		50% {
			opacity: var(--enc-phase-glow-strength);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sign::after {
			animation: none;
		}
	}
	.live {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.live i {
		flex: none;
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-radius: 50%;
		background: var(--enc-color-accent-cheer);
		--enc-glow-color: var(--enc-color-accent-cheer);
		box-shadow: var(--enc-glow-sm);
	}
	.lastcall {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
	.lastcall :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-late);
	}
	/* G-21's swap plate: the warn plate (S-01's look, app.css `.warnplate`), Cancel a link at its end. It wraps: once
	   the text's longest word and Cancel don't fit side by side, Cancel drops under it at the end (#5219). */
	.plate {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
		color: var(--enc-color-text-primary);
	}
	/* As the h2 below: sized from its longest word, and a word wider than the plate still breaks. */
	.plate p {
		flex: 1 1 min-content;
		min-width: 0;
		margin: 0;
		overflow-wrap: break-word;
	}
	.plate > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-warn-fg);
	}
	/* A 44 px tap whose padding the negative margins take back, so the link sits on the text's line. */
	.lnk {
		appearance: none;
		flex: none;
		margin-inline-start: auto;
		padding: calc((var(--enc-size-tap-min) - 1lh) / 2) 0;
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		border: 0;
		background: none;
		color: var(--enc-color-accent-add);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	/* Sized from its longest word: once that word and See all with ⋯ no longer fit side by side, they drop under the
	   title, so an ordinary name is never broken inside ("Alexandrin / a", #5062). Ordinary names still fit, so the row
	   is unchanged for them. A word wider than the whole row (a 63-character curator, #3722) takes the
	   line, with See all and ⋯ under it, and still breaks so the page never scrolls sideways. h2s, as the shelves'
	   (#4918). */
	h2 {
		flex: 1 1 min-content;
		min-width: 0;
		margin: 0 0 var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: break-word;
	}
	/* H-10 §3 (a): a crate's ⋯, after See all; borderless, 44 px. */
	/* Each action stays whole, but when See all and New playlist outgrow the row they wrap onto two lines instead of
	   pushing the page sideways (#5386). */
	.acts {
		flex: 0 1 auto;
		min-width: 0;
		display: inline-flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: center;
		gap: 0 var(--enc-space-md);
		white-space: nowrap;
	}
	.more {
		appearance: none;
		display: inline-grid;
		place-items: center;
		min-width: var(--enc-size-tap-min);
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--enc-color-text-secondary);
		cursor: pointer;
	}
	.more :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The group's label row: the heading, then See all to G-09, as a shelf's (C3). */
	.lbl {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 var(--enc-space-sm);
	}
	.lbl > .acts {
		margin-inline-start: auto;
	}
	.lbl a {
		min-height: var(--enc-size-tap-min);
		display: inline-flex;
		align-items: center;
		color: var(--enc-color-accent-add);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		text-underline-offset: 0.2em;
	}
	.crates ul,
	.playlists ul {
		display: flex;
		gap: var(--enc-space-md);
		margin: 0 calc(var(--enc-space-base) * -1);
		padding: 0 var(--enc-space-base);
		list-style: none;
		overflow-x: auto;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
	}
	.crates li {
		flex: none;
		width: calc(var(--enc-size-tile-rail) * 1.1);
		scroll-snap-align: start;
	}
	/* G-12's line, as a rail card: wide enough for its art, name and count, with the next one peeking in. */
	.playlists li {
		flex: none;
		width: min(85%, 18rem);
		scroll-snap-align: start;
	}
	/* 320 folds (G-05 §3): the name leaves the heading, the status line and the shelves' caption tags go, your chip
	   keeps only its initial (the link's aria-label still names you) and, as the prototype's, its padding, and
	   Surprise me goes icon-only, a tap-min square. */
	@media (width <= 22.5em) {
		.nm,
		.status,
		.surp-word,
		.gear-word,
		.you :global(.name),
		.bd :global([data-shelf] .cap) {
			display: none;
		}
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
		.top :global(.surp) {
			width: var(--enc-size-tap-min);
			padding: 0;
		}
	}
	/* The canvas (#6090, ENC-NGW-006): the top band asks the same "What'll you sing, Sam?" and holds Surprise me, so the
	   title row gives way as the pin does (shell.css). The heading stays for screen readers and focus on arrival
	   (G-05 §6), out of sight as the global `.vh`; the second Surprise me goes; the status row loses the pull-up it took
	   from the gap under the heading. */
	:global(.enc-canvas) .top {
		position: absolute;
		width: 1px;
		height: 1px;
		min-height: 0;
		margin: -1px;
		padding: 0;
		border: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	:global(.enc-canvas) .top :global(.surp) {
		display: none;
	}
	/* r6 (`spot-rest`): the browse takes the centre column's own edges, the search row's, with no gutter of its own;
	   the status row goes too, since the top band's Room count holds it; and the groups' headings are the shelves' small
	   caps label (Shelf.svelte). */
	:global(.enc-canvas) .bd {
		padding-inline: 0;
	}
	:global(.enc-canvas) .head > .status {
		display: none;
	}
	:global(.enc-canvas) .lbl h2 {
		margin-bottom: var(--enc-space-sm);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	:global(.enc-canvas) .lbl a {
		text-decoration: none;
		font-weight: var(--enc-font-weight-regular);
	}
	/* Wide (R2-01, G-05-AT-11): the page sits in the content column; the rail names you, so the chip and the status row
	   go, and the heading sets at phone.display with a borderless Surprise me. Last, so it wins over the phone rules. */
	@media (width >= 64em) {
		.pin,
		.bd {
			--lead: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			padding-left: var(--lead);
			padding-right: max(var(--enc-space-xl), 100% - var(--lead) - var(--enc-size-content));
		}
		.you,
		.status {
			display: none;
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
		.top :global(.surp) {
			border: 0;
			padding-inline: var(--enc-space-2xs);
		}
	}
</style>
