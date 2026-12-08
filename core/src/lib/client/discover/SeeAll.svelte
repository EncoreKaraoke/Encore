<!-- G-07 See all: a history shelf's whole list behind Discover's See all. The title row (Back, title, Search), the sub
  line, the All / Ready now chips counted over the full list (D-10), then the rows, 50 a page, the next page asked for
  as the end comes near. The first page streams in under S-04's Loading. A chip replaces the URL, never pushes (AT-03).
  Add is G-05's: one `line.add` through the ops queue (D-04), so it queues offline (AR-23).
  A row's body opens G-10's sheet.
  Back with no in-app entry goes to Discover. -->
<script lang="ts">
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import { t } from '$lib/copy';
	import { durations } from '$lib/design/tokens';
	import { party } from '$lib/party/store.svelte';
	import type { SongView } from '$lib/party/types';
	import type { ApiError, ApiOk, SeeAllShelfId, ShelfPage, Song } from '$lib/contract';
	import { ops } from '$lib/client/shell/session';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import FilterChips from '$lib/components/enc/chips/FilterChips.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import { openSongSheet } from '$lib/client/shell/history.svelte';
	import { joinPages, rowViewOf, type SeeAllFilter } from './see-all';
	import { uuid } from '$lib/uuid';

	let { shelf, f, first }: { shelf: SeeAllShelfId; f: SeeAllFilter; first: Promise<ShelfPage | null> } = $props();

	// The streamed first page, then every page after it joined on (no song twice, AR-13).
	let head = $state<ShelfPage | null | undefined>(undefined);
	let rows = $state<Song[]>([]);
	let next = $state<string | undefined>(undefined);
	let more = $state(false);
	$effect(() => {
		const p = first;
		head = undefined;
		rows = [];
		next = undefined;
		void p.then((pg) => {
			if (p !== first) return;
			head = pg;
			rows = pg?.songs ?? [];
			next = pg?.next;
		});
	});

	async function loadMore() {
		if (!next || more) return;
		const p = first;
		more = true;
		try {
			const q = new URLSearchParams({ cursor: next, ...(f === 'ready' ? { f } : {}) });
			const res = await fetch(`/api/room/shelves/${shelf}?${q}`);
			const body = (await res.json()) as ApiOk<ShelfPage> | ApiError;
			if (p !== first || !body.ok) return;
			rows = joinPages(rows, body.data.songs);
			next = body.data.next;
		} catch {
			// The sentinel asks again when it next comes into view.
		} finally {
			more = false;
		}
	}

	// The next page is asked for once the last rows come near (G-07 §5), so the list never stops at 50.
	let sentinel = $state<HTMLElement | null>(null);
	$effect(() => {
		const el = sentinel;
		if (!el) return;
		const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && void loadMore(), {
			rootMargin: '0px 0px 50% 0px'
		});
		io.observe(el);
		return () => io.disconnect();
	});

	// A song.upsert re-renders its row (G-07 §7): the store's copy wins while the list keeps it held.
	$effect(() => party.hold(rows.map((s) => s.id)));
	const live = (s: Song): Song => {
		const now = party.songs.get(s.id);
		return now ? { ...s, state: now.state } : s;
	};
	const views = $derived(
		rows
			.map(live)
			.filter((s) => f !== 'ready' || s.state === 'ready')
			.map(rowViewOf)
	);

	// C2 `mine` and `added`, as G-05.
	const mine = $derived(
		new Set(party.myTurns.map((id) => party.turns.get(id)?.songId).filter((x): x is string => !!x))
	);
	const added = new SvelteSet<string>();
	function add(song: SongView) {
		if (mine.has(song.id)) return dup();
		const turnId = uuid();
		added.add(song.id);
		const untick = setTimeout(() => added.delete(song.id), durations.done);
		ops()?.run(
			{ op: 'line.add', turnId, songId: song.id },
			{
				// A banned song's reject opens G-06 §12's popup, which names it (D-49).
				title: song.title,
				apply: () => () => {
					clearTimeout(untick);
					added.delete(song.id);
				},
				inverse: { op: 'line.remove', turnId },
				message: () => {
					const turn = party.turns.get(turnId);
					// The Add started your song (an empty room): You're up says so (as songs/add.svelte.ts).
					if (party.now?.turnId === turnId) return '';
					if (song.state === 'prep') return t.toast.add.prep(song.title);
					if (turn?.place && turn.etaMin != null && party.myTurns[0] === turnId)
						return t.toast.add.placed(song.title, turn.place, turn.etaMin);
					return t.toast.add.later(song.title);
				}
			}
		);
	}
	const dup = () => toast.info(t.toast.add.dup);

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
	let inApp = false;
	afterNavigate((nav) => {
		if (nav.type !== 'enter' && nav.from && nav.from.url.pathname !== page.url.pathname) inApp = true;
	});
	function back() {
		if (inApp) history.back();
		else void goto(resolve('/'), { replaceState: true });
	}

	const title = $derived(t.shelf[shelf].title);
	const sub = $derived(t.browse.sub[shelf]);
	const chips = $derived(
		head
			? [
					{ value: 'all', label: t.chips.filter.all, count: head.total },
					{ value: 'ready', label: t.chips.filter.ready, count: head.readyCount }
				]
			: []
	);
</script>

<main data-ui="enc" data-region="browse" class="browse">
	<div class="top" data-region="browse-head">
		<Button variant="secondary" size="icon" aria-label={t.browse.back} onclick={back}
			><Back aria-hidden="true" /></Button
		>
		<h2 class="big" tabindex="-1">{title}</h2>
		<Button variant="secondary" size="icon" href={resolve('/search')} aria-label={t.browse.search}
			><Search aria-hidden="true" /></Button
		>
	</div>
	{#if sub}<p class="sub">{sub}</p>{/if}

	<Loading pending={head === undefined} label={t.state.loading.generic} shape="rows">
		{#if head === null}
			<div class="error" role="alert">
				<p>{t.browse.error}</p>
				<span
					><Button variant="secondary" size="tap" onclick={() => void invalidateAll()}>{t.state.tryAgain}</Button></span
				>
			</div>
		{:else if head}
			<div data-region="browse-filters">
				<FilterChips value={f} options={chips} label={t.chips.filter.label} onchange={show} />
			</div>
			{#if views.length}
				<ul class="rows" data-region="browse-list">
					{#each views as song (song.id)}
						<li>
							<SongCard
								song={song}
								layout="row"
								showYear
								added={added.has(song.id)}
								mine={mine.has(song.id)}
								onopen={(id) => openSongSheet(id)}
								onadd={() => add(song)}
								onmine={dup}
							/>
						</li>
					{/each}
				</ul>
				{#if next}
					<div bind:this={sentinel} aria-hidden="true"></div>
					{#if more}<SkeletonRows count={3} label={null} />{/if}
				{/if}
			{:else if f === 'ready' && head.total > 0}
				<div data-region="browse-empty">
					<EmptyCard icon={Music} title={t.browse.noneReady.title} body={t.browse.noneReady.body}>
						{#snippet actions()}
							<Button variant="primary" size="tap" onclick={() => show('all')}>{t.browse.noneReady.action}</Button>
						{/snippet}
					</EmptyCard>
				</div>
			{:else}
				<div data-region="browse-empty">
					<EmptyCard icon={Music} title={t.browse.empty.title} body={t.browse.empty.body}>
						{#snippet actions()}
							<Button variant="primary" size="tap" href={resolve('/search')}>{t.browse.empty.search}</Button>
							<Button variant="quiet" size="tap" onclick={back}>{t.browse.empty.back}</Button>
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
	@media (width > 37.5em) {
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
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* Wider than a phone, song lists go two-up (WIDE.md, ENC-WIDE-004). */
	@media (width > 37.5em) {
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
</style>
