<!-- G-08 Crate: one hand-made collection as a list with Add on every song. G-07's page with a by line in place of its
  sub line: the top row (Back, the crate's name, Search), "Alex's crate" and Edit crate, All / Ready now, then the rows. Edit crate is the page's one room control (`crates`, D-02): locked, it keeps
  its place with a lock that opens C-24's sheet; offline, it waits. Add is G-05's; a row's body opens G-10's sheet.
  Back with no in-app entry goes to Discover. On the canvas (ENC-NGW-006) a centre page: ListHero with "Crate · from
  Alex", Edit crate and Add a random one; one column of rows. shortcut: a banned song's popup is G-06's. -->
<script lang="ts">
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { firstChip, focusOnArrival, keepRowFocus } from '$lib/client/shell/focus';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import type { Crate, Song } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import FilterChips from '$lib/components/enc/chips/FilterChips.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import { filterOf } from '$lib/client/discover/see-all';
	import { songViewOf } from '$lib/party/song-view';
	import { openSongSheet } from '$lib/client/shell/history.svelte';
	import { editOf, emptyOf, type CrateLoad } from './crate';
	import { layout } from '$lib/client/layout.svelte';
	import ListHero from '$lib/client/wide/ListHero.svelte';
	import NoneReadyPlate from '$lib/client/wide/NoneReadyPlate.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';

	let { crate }: { crate: Promise<CrateLoad> } = $props();

	// undefined while on the way (S-04), null when it didn't load.
	let data = $state<CrateLoad | undefined>(undefined);
	let loadedAt = 0;
	$effect(() => {
		const p = crate;
		void p.then((c) => {
			if (p !== crate) return;
			data = c;
			loadedAt = Date.now();
		});
	});
	// Others' crate edits aren't pushed (D-09): shown again after a minute away, the page asks again (§7). Only an ok
	// answer replaces the list: a failure, offline or a crate now under 3 ready (its 404) leaves the page as it is until
	// left (§1, §5, DL-C-18; #4908), as G-09's tiles do. The next return asks again.
	$effect(() => {
		const onVisible = async () => {
			const held = data;
			if (document.visibilityState !== 'visible' || !held || Date.now() - loadedAt <= 60_000) return;
			loadedAt = Date.now();
			const body = await api.get<Crate>(`/api/room/crates/${encodeURIComponent(held.id)}`);
			if (body.ok && data === held) data = body.data;
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});

	const f = $derived(filterOf(page.url.searchParams.get('f')));
	// A song.upsert re-renders its row (§7): the store's copy wins while the page holds it.
	const songs = $derived(data?.songs ?? []);
	$effect(() => party.hold(songs.map((s) => s.id)));
	const live = (s: Song): Song => {
		const now = party.songs.get(s.id);
		return now ? { ...s, state: now.state } : s;
	};
	const all = $derived(songs.map(live));
	const readyCount = $derived(all.filter((s) => s.state === 'ready').length);
	const views = $derived(all.filter((s) => f !== 'ready' || s.state === 'ready').map(songViewOf));

	/** The chip's filter in the URL, replacing the entry: a chip adds no history (G-07 §6). */
	function show(to: string) {
		const url = new URL(page.url);
		if (to === 'ready') url.searchParams.set('f', 'ready');
		else url.searchParams.delete('f');
		// This page's own URL with only its query changed: nothing for resolve() to resolve.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(url, { replaceState: true, keepFocus: true, noScroll: true });
	}

	// Back: the entry before when it is the app's own, else Discover in its place (G-07 §6).
	afterNavigate((nav) => void focusOnArrival(nav));
	function back() {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/'), { replaceState: true });
	}

	const maker = $derived(data?.by ? party.personView(data.by.singerId) : null);
	// Offline is the socket down for 3 s, S-01's own count (#4911): a page open's `connecting` doesn't draw
	// Reconnecting….
	const edit = $derived(editOf(party.me?.capabilities.crates, connectionBanner.showFor !== 'offline'));
	const offId = $props.id();
	const hostName = $derived(
		(party.room?.host && party.people.get(party.room.host.by.singerId)?.firstName) || t.singer.host
	);

	// G-05 §7's Add, with C2 `mine` and `added`. A banned song's popup names it; the crate still lists it (D-49).
	const adder = new AddSong();

	// ENC-NGW-006 (r6 `spot-list-crate`): on the canvas a centre page, ListHero under the title, with Add a random one:
	// a ready song of the crate's not already yours in the line, as the artist list's.
	const canvas = $derived(layout.canvas);
	const pickable = $derived(
		views.filter((s) => s.state === 'ready' && !adder.mine.has(s.id) && !adder.added.has(s.id))
	);
	function random(): void {
		const song = pickable[Math.floor(Math.random() * pickable.length)];
		if (song) adder.add(song);
	}
	function showAll(): void {
		firstChip()?.focus();
		show('all');
	}
</script>

{#snippet randomOne()}
	<Button variant="primary" size="tap" onclick={random}><Plus aria-hidden="true" />{t.song.artistList.random}</Button>
{/snippet}

<main data-region="crate" class="crate">
	<div class="top" data-region="crate-head">
		<Button variant="secondary" size="icon" aria-label={t.browse.back} onclick={back}
			><Back aria-hidden="true" /></Button
		>
		<!-- A crate that didn't load names that, so arrival's focus never lands on a nameless heading (#5001). -->
		<h1 class="big" tabindex="-1">{data === null ? t.browse.error : (data?.name ?? '')}</h1>
		{#if !canvas}
			<Button variant="secondary" size="icon" href={resolve('/search')} aria-label={t.browse.search}
				><Search aria-hidden="true" /></Button
			>
		{/if}
	</div>
	<!-- Mounted from the start, so the failure is announced when it lands: the heading's text changes under focus,
	  which nothing reads out. Visually hidden, as the heading already shows it. A live region, not an empty `alert`. -->
	<p class="vh" aria-live="assertive" aria-atomic="true" data-region="crate-error-live">
		{data === null ? t.browse.error : ''}
	</p>

	<Loading pending={data === undefined} label={t.state.loading.generic} shape="rows">
		{#if data === null}
			<div class="error">
				<span
					><Button
						variant="secondary"
						size="tap"
						onclick={() => {
							focusPageHeading();
							void invalidateAll();
						}}>{t.state.tryAgain}</Button
					></span
				>
			</div>
		{:else if data}
			{@const id = data.id}
			{#snippet editCrate()}
				{#if edit === 'link'}
					<a class="lnk" href={resolve(`/room/crates/${id}`)}>{t.crate.edit}</a>
				{:else if edit === 'locked'}
					<button
						type="button"
						class="lnk lk"
						aria-label={t.crate.editLocked(hostName)}
						onclick={() => openLocked('crates')}><Lock aria-hidden="true" />{t.crate.edit}</button
					>
				{:else}
					<button type="button" class="lnk" disabled aria-describedby={offId}>{t.crate.edit}</button>
					<span id={offId} class="sub off"><Wifi aria-hidden="true" />{t.state.conn.chip}</span>
				{/if}
			{/snippet}
			{#if canvas}
				<ListHero
					art={views[0]}
					meta={t.song.artistList.count(all.length, readyCount)}
					actions={pickable.length ? randomOne : undefined}
				>
					{#snippet kind()}
						<span data-region="crate-by">{maker ? t.crate.from(maker.firstName) : t.crate.kind}</span>
						{@render editCrate()}
					{/snippet}
				</ListHero>
			{:else}
				<div class="by" data-region="crate-by">
					{#if maker}<span class="sub">{t.crate.byline(maker.firstName)}</span>{/if}
					{@render editCrate()}
				</div>
			{/if}

			<div data-region="browse-filters">
				<FilterChips
					value={f}
					options={[
						{ value: 'all', label: t.chips.filter.all, count: all.length },
						{ value: 'ready', label: t.chips.filter.ready, count: readyCount }
					]}
					label={t.chips.filter.label}
					onchange={show}
				/>
			</div>

			{#if views.length}
				<!-- #4999: a row that leaves Ready now while it holds focus hands it to the next row. -->
				<ul class="rows" data-region="browse-list" use:keepRowFocus>
					{#each views as song (song.id)}
						<li>
							<SongCard
								song={song}
								layout="row"
								added={adder.added.has(song.id)}
								mine={adder.mine.has(song.id)}
								onopen={(id) => openSongSheet(id)}
								onadd={() => adder.add(song)}
								onmine={() => adder.dup()}
							/>
						</li>
					{/each}
				</ul>
			{:else if emptyOf(f, all.length) === 'empty'}
				<div data-region="browse-empty">
					<EmptyCard icon={Music} title={t.browse.empty.title}>
						{#snippet actions()}
							<Button variant="primary" size="tap" href={resolve('/search')}>{t.browse.empty.search}</Button>
							<Button variant="quiet" size="tap" onclick={back}>{t.browse.back}</Button>
						{/snippet}
					</EmptyCard>
				</div>
			{:else if canvas}
				<NoneReadyPlate onshowall={showAll} />
			{:else}
				<div data-region="browse-empty">
					<EmptyCard icon={Music} title={t.browse.noneReady.title}>
						{#snippet actions()}
							<Button variant="primary" size="tap" onclick={showAll}>{t.browse.noneReady.action}</Button>
						{/snippet}
					</EmptyCard>
				</div>
			{/if}
		{/if}
	</Loading>
</main>

<style>
	/* The prototype's `.bd` as G-07's See all: `gap-lg` down the column at every width (#3635); two phones wide on a
	   tablet, the content column on wide (WIDE.md). */
	.crate {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	@media (width >= 37.5em) {
		.crate {
			--colw: calc(var(--enc-size-phone) * 2);
			padding-inline: max(var(--enc-space-xl), (100% - var(--colw)) / 2);
		}
	}
	@media (width >= 64em) {
		.crate {
			--colw: var(--enc-size-content);
		}
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	/* The name wraps, never truncates (§11: 24 characters at most, D-09). */
	.big {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		outline: none;
	}
	/* Wide, a page title is one step up (the prototype's R2-07), as See all's and All crates'. */
	@media (width >= 64em) {
		.big {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	/* The by line, pulled up `space.md` under the title (§3.2); at 320 the link wraps under the words. */
	.by {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-top: calc(-1 * var(--enc-space-md));
		min-width: 0;
	}
	.sub {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.off {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
	}
	.off :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		color: var(--enc-color-status-warn-fg);
	}
	/* A 44 px tap whose padding the negative margins take back, so the row is the text's height (#3635), as Discover's. */
	.lnk {
		appearance: none;
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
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
	.lnk :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.lnk.lk {
		color: var(--enc-color-text-secondary);
	}
	.lnk:disabled {
		cursor: not-allowed;
		opacity: var(--enc-opacity-disabled);
	}
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* Wider than a phone, song lists go two-up (WIDE.md, ENC-WIDE-004). */
	@media (width >= 37.5em) {
		.rows {
			grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-phone) * 0.9)), 1fr));
			gap: var(--enc-space-2xs) var(--enc-space-md);
			min-width: 0;
		}
		/* Two rows side by side are one height, as the prototype's grid items stretch (as See all's). */
		.rows > li {
			display: grid;
		}
	}
	/* ENC-NGW-006: a centre page takes the centre column's own edges (r6 `spot-list-crate`), its rows one column. */
	:global(.enc-canvas) .crate {
		padding: 0;
	}
	:global(.enc-canvas) .rows {
		grid-template-columns: minmax(0, 1fr);
	}
</style>
