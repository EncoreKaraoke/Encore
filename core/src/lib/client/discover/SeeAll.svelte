<!-- G-07 See all: a history shelf's whole list behind Discover's See all. The title row (Back, title, Search), the sub
  line, the All / Ready now chips counted over the full list (D-10), then the rows, 50 a page, the next page asked for
  as the end comes near. On the phone (ENC-NGRM-002, list-shelf) the head is ListHead's and the rows are flat, each
  with its ⋯ (AT-RM-04); None ready is list-none's plate. The first page streams in under S-04's Loading. A chip replaces the URL, never pushes (AT-03).
  Add is G-05's: one `line.add` through the ops queue (D-04), so it queues offline (AR-23).
  A row's body opens G-10's sheet.
  Back with no in-app entry goes to Discover. On the canvas (ENC-NGW-006) a centre page: ListHero under the title,
  one column of rows, and Ready now's none a warn plate. -->
<script lang="ts">
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { firstChip, focusLastRow, focusOnArrival, keepRowFocus } from '$lib/client/shell/focus';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { HISTORY_MIN, type RoomHistory, type SeeAllShelfId, type ShelfPage, type Song } from '$lib/party/phone-view';
	import { ShelfPages } from './see-all-pages.svelte';
	import RoomHistoryHead from './RoomHistory.svelte';
	import { request } from '$lib/party/api';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import FilterChips from '$lib/components/enc/chips/FilterChips.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import { openSongSheet } from '$lib/client/shell/history.svelte';
	import type { SeeAllFilter } from './see-all';
	import { songViewOf } from '$lib/party/song-view';
	import { layout } from '$lib/client/layout.svelte';
	import { SEP } from '$lib/text/dots';
	import ListHead from './ListHead.svelte';
	import PhoneSongRows from './PhoneSongRows.svelte';
	import ListHero from '$lib/client/wide/ListHero.svelte';
	import NoneReadyPlate from '$lib/client/wide/NoneReadyPlate.svelte';

	let {
		shelf,
		f,
		first,
		loves
	}: {
		shelf: SeeAllShelfId;
		f: SeeAllFilter;
		first: Promise<ShelfPage | null>;
		/** The room loves' history head (#2881); null for the other shelves. */
		loves?: Promise<RoomHistory | null>;
	} = $props();

	// The streamed first page, then every page after it joined on; a chip filters in place (#4913).
	const pages = new ShelfPages((path, signal) => request(path, { signal }));
	$effect(() => pages.show(shelf, f, first));

	// The room loves' head keeps its last answer while a chip's reload brings the next (#4913), rather than blanking.
	let lovesHead = $state<RoomHistory | null>(null);
	$effect(() => {
		const p = loves;
		if (!p) {
			lovesHead = null;
			return;
		}
		void p.then((h) => {
			if (p === loves) lovesHead = h;
		});
	});
	const showHead = $derived(!!lovesHead && lovesHead.sung >= HISTORY_MIN);
	// On a phone the head folds to one line under the chips, so they and the first Add stay in view (#4918, AT-01).
	const phone = $derived(layout.size === 'phone');
	// ENC-NGW-006: on the canvas a centre page, its head r6's `spot-shelf` (ListHero) with Search a button in it.
	const canvas = $derived(layout.canvas);

	// The next page is asked for once the last rows come near (G-07 §5), so the list never stops at 50.
	let sentinel = $state<HTMLElement | null>(null);
	let rowsEl = $state<HTMLElement | null>(null);
	$effect(() => {
		const el = sentinel;
		if (!el) return;
		const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && void pages.loadMore(), {
			rootMargin: '0px 0px 50% 0px'
		});
		io.observe(el);
		return () => io.disconnect();
	});

	// A song.upsert re-renders its row (G-07 §7): the store's copy wins while the list keeps it held.
	$effect(() => party.hold(pages.rows.map((s) => s.id)));
	const live = (s: Song): Song => {
		const now = party.songs.get(s.id);
		return now ? { ...s, state: now.state } : s;
	};
	const views = $derived(
		pages.rows
			.map(live)
			.filter((s) => f !== 'ready' || s.state === 'ready')
			.map(songViewOf)
	);

	// G-05's Add, with C2 `mine` and `added`.
	const songs = new AddSong();

	/** The chip's filter in the URL, replacing the entry: the chip adds no history (G-07 §6). */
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
	// #5001: named for where it goes; history isn't there on the server, so it is read once mounted.
	let backLabel = $state<string>(t.browse.back);
	$effect(() => void (backLabel = hasAppEntryBefore() ? t.nav.back : t.browse.back));

	const title = $derived(t.shelf[shelf].title);
	const sub = $derived(t.browse.sub[shelf]);
	const head = $derived(pages.head);
	// ENC-NGRM-002 (list-shelf, list-none): the phone head's meta, its sub line and count, or Ready now's count.
	const phoneMeta = $derived(
		!head
			? sub
			: f === 'ready'
				? t.browse.readyNow(head.readyCount)
				: [sub, t.search.scope.songs(head.total)].filter(Boolean).join(SEP)
	);
	// The canvas's count line: "Newest first · 23 songs · 12 ready", counted over the full list as the chips are.
	const meta = $derived(
		[sub, head && t.song.artistList.count(head.total, head.readyCount)].filter(Boolean).join(' · ') || undefined
	);
	const chips = $derived(
		head
			? [
					{ value: 'all', label: t.chips.filter.all, count: head.total },
					{ value: 'ready', label: t.chips.filter.ready, count: head.readyCount }
				]
			: []
	);
</script>

<main data-region="browse" class="browse" class:phone={!canvas}>
	{#if canvas}
		<div class="top" data-region="browse-head">
			<Button variant="secondary" size="icon" aria-label={backLabel} onclick={back}><Back aria-hidden="true" /></Button>
			<h1 class="big" tabindex="-1">{title}</h1>
		</div>
		<ListHero art={views[0]} meta={meta}>
			{#snippet kind()}{t.browse.kind}{/snippet}
			{#snippet actions()}<Button variant="secondary" size="tap" href={resolve('/search')}>{t.browse.search}</Button
				>{/snippet}
		</ListHero>
	{:else}
		<ListHead
			kicker={t.browse.kind}
			title={title}
			meta={phoneMeta}
			backLabel={backLabel}
			onback={back}
			region="browse-head"
		/>
	{/if}
	{#if showHead && lovesHead && !phone}<RoomHistoryHead history={lovesHead} />{/if}

	<Loading pending={head === undefined} label={t.state.loading.generic} shape="rows">
		{#if head === null}
			<div class="error" role="alert">
				<p>{t.browse.error}</p>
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
		{:else if head}
			<div data-region="browse-filters">
				<FilterChips value={f} options={chips} label={t.chips.filter.label} onchange={show} />
			</div>
			{#if showHead && lovesHead && phone}<RoomHistoryHead history={lovesHead} fold />{/if}
			{#if views.length}
				{#if !layout.canvas}
					<PhoneSongRows songs={views} adder={songs} bind:list={rowsEl} />
				{:else}
					<!-- #4999: a row that leaves Ready now while it holds focus hands it to the next row. -->
					<ul class="rows" data-region="browse-list" bind:this={rowsEl} use:keepRowFocus>
						{#each views as song (song.id)}
							<li>
								<SongCard
									song={song}
									layout="row"
									added={songs.added.has(song.id)}
									mine={songs.mine.has(song.id)}
									onopen={(id) => openSongSheet(id)}
									onadd={() => songs.add(song)}
									onmine={() => songs.dup()}
								/>
							</li>
						{/each}
					</ul>
				{/if}
				{#if pages.next && pages.moreFailed}
					<!-- The alert is the line alone; Try again sits beside it, not inside (the #4948 review). -->
					<div class="error" data-region="browse-more-error">
						<p role="alert">{t.browse.moreError}</p>
						<span
							><Button
								variant="secondary"
								size="tap"
								onclick={() => {
									// Before Try again goes: the last row, where the new rows join, keeps the reader's place.
									focusLastRow(rowsEl);
									void pages.loadMore();
								}}>{t.state.tryAgain}</Button
							></span
						>
					</div>
				{:else if pages.next}
					<div bind:this={sentinel} aria-hidden="true"></div>
					{#if pages.more}<SkeletonRows count={3} label={null} />{/if}
				{/if}
			{:else if pages.filtering}
				<!-- Ready now's page is on its way and none of the rows up yet are ready: rows, not "None of these…" (#5001). -->
				<SkeletonRows count={3} label={null} />
			{:else if f === 'ready' && head.total > 0 && canvas}
				<NoneReadyPlate
					onshowall={() => {
						firstChip()?.focus();
						show('all');
					}}
				/>
			{:else if f === 'ready' && head.total > 0}
				<!-- list-none: the plate with Show all at its end. -->
				<p class="plate" data-region="browse-empty">
					<b>{t.browse.noneReady.title}</b>
					<button
						type="button"
						class="lnk"
						onclick={() => {
							firstChip()?.focus();
							show('all');
						}}>{t.browse.noneReady.action}</button
					>
				</p>
			{:else}
				<div data-region="browse-empty">
					<EmptyCard icon={Music} title={t.browse.empty.title}>
						{#snippet actions()}
							<Button variant="primary" size="tap" href={resolve('/search')}>{t.browse.empty.search}</Button>
							<Button variant="quiet" size="tap" onclick={back}>{t.browse.back}</Button>
						{/snippet}
					</EmptyCard>
				</div>
			{/if}
		{/if}
	</Loading>
</main>

<style>
	/* The prototype's `.bd`, as Search's: `gap-lg` down the column; two phones wide on a tablet, the content column on
	   wide. */
	.browse {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	@media (width >= 37.5em) {
		.browse {
			--colw: calc(var(--enc-size-phone) * 2);
			padding-inline: max(var(--enc-space-xl), (100% - var(--colw)) / 2);
		}
	}
	@media (width >= 64em) {
		.browse {
			--colw: var(--enc-size-content);
		}
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.big {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	/* Wide, a page title is one step up (the prototype's R2-07), as All crates' and a playlist's. */
	@media (width >= 64em) {
		.big {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	/* Pulled up under the title (G-07 §3.2). */
	.sub {
		margin: calc(var(--enc-space-md) * -1) 0 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		text-wrap: pretty;
	}
	.rows {
		display: grid;
		/* No wider than the list: an `auto` column took a row's min-content, so the Added pill could run its row
		   past a 320 phone's edge (#4449). */
		grid-template-columns: minmax(0, 1fr);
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
		/* Two rows side by side are one height, as the prototype's grid items stretch (as Search's). */
		.rows > li {
			display: grid;
		}
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
	}
	/* The phone's column: the head's own gaps, the chips and rows closer under it. */
	.browse.phone {
		gap: var(--enc-space-md);
	}
	/* list-none's plate: the line, then Show all at its end; it wraps under at 320. */
	.plate {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--enc-space-2xs) var(--enc-space-sm);
		margin: 0;
		padding: var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-border-strong);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-raised);
	}
	/* A 44 px tap whose padding the negative margins take back, as Discover's. */
	.lnk {
		appearance: none;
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
	/* ENC-NGW-006: a centre page takes the centre column's own edges (r6 `spot-shelf`), its rows one column. */
	:global(.enc-canvas) .browse {
		padding: 0;
	}
	:global(.enc-canvas) .rows {
		grid-template-columns: minmax(0, 1fr);
	}
</style>
