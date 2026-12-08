<!-- G-08 Crate: one hand-made collection as a list with Add on every song. G-07's page with a by line in place of its
  sub line: the top row (Back, the crate's name, Search), the maker's chip, "made this crate for tonight" and Edit
  crate, All / Ready now, then the rows. Edit crate is the page's one room control (`crates`, D-02): locked, it keeps
  its place with a lock that opens C-24's sheet; offline, it waits. Add is G-05's; a row's body opens G-10's sheet.
  Back with no in-app entry goes to Discover. shortcut: a banned song's popup is G-06's; the tablet and wide layouts
  are phase 5. -->
<script lang="ts">
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import { t } from '$lib/copy';
	import { durations } from '$lib/design/tokens';
	import { party } from '$lib/party/store.svelte';
	import type { SongView } from '$lib/party/types';
	import type { Song } from '$lib/contract';
	import { ops } from '$lib/client/shell/session';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import FilterChips from '$lib/components/enc/chips/FilterChips.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import { filterOf, rowViewOf } from '$lib/client/discover/see-all';
	import { openSongSheet } from '$lib/client/shell/history.svelte';
	import { editOf, type CrateLoad } from './crate';
	import { uuid } from '$lib/uuid';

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
	// Others' crate edits aren't pushed (D-09): shown again after a minute away, the page asks again (§7).
	$effect(() => {
		const onVisible = () => {
			if (document.visibilityState === 'visible' && loadedAt && Date.now() - loadedAt > 60_000) void invalidateAll();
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
	const views = $derived(all.filter((s) => f !== 'ready' || s.state === 'ready').map(rowViewOf));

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
	let inApp = false;
	afterNavigate((nav) => {
		if (nav.type !== 'enter' && nav.from && nav.from.url.pathname !== page.url.pathname) inApp = true;
	});
	function back() {
		if (inApp) history.back();
		else void goto(resolve('/'), { replaceState: true });
	}

	const maker = $derived(data?.by ? party.personView(data.by.singerId) : null);
	const edit = $derived(editOf(party.me?.capabilities.crates, party.connection === 'online'));
	const offId = $props.id();
	const hostName = $derived(
		(party.room?.host && party.people.get(party.room.host.by.singerId)?.firstName) || t.singer.host
	);

	// C2 `mine` and `added`, and Add as G-05 §7.
	const mine = $derived(
		new Set(party.myTurns.map((id) => party.turns.get(id)?.songId).filter((x): x is string => !!x))
	);
	const added = new SvelteSet<string>();
	const dup = () => toast.info(t.toast.add.dup);
	function add(song: SongView) {
		if (mine.has(song.id)) return dup();
		const turnId = uuid();
		added.add(song.id);
		const untick = setTimeout(() => added.delete(song.id), durations.done);
		ops()?.run(
			{ op: 'line.add', turnId, songId: song.id },
			{
				// A banned song's reject opens G-06 §12's popup, which names it; the crate still lists it (D-49).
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
</script>

<main data-ui="enc" data-region="crate" class="crate">
	<div class="top" data-region="crate-head">
		<Button variant="secondary" size="icon" aria-label={t.browse.back} onclick={back}
			><Back aria-hidden="true" /></Button
		>
		<h2 class="big" tabindex="-1">{data?.name ?? ''}</h2>
		<Button variant="secondary" size="icon" href={resolve('/search')} aria-label={t.browse.search}
			><Search aria-hidden="true" /></Button
		>
	</div>

	<Loading pending={data === undefined} label={t.state.loading.generic} shape="rows">
		{#if data === null}
			<div class="error" role="alert">
				<p>{t.browse.error}</p>
				<span
					><Button variant="secondary" size="tap" onclick={() => void invalidateAll()}>{t.state.tryAgain}</Button></span
				>
			</div>
		{:else if data}
			<div class="by" data-region="crate-by">
				{#if maker}
					<SingerChip person={maker} size="md" showHost={maker.isHost} truncate />
					<span class="sub">{t.crate.byline}</span>
				{:else}
					<span class="sub">{t.crate.bylineNone}</span>
				{/if}
				{#if edit === 'link'}
					<!-- shortcut: C-13's page isn't a route yet, so resolve() can't type it. -->
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a class="lnk" href={`/room/crates/${data.id}`}>{t.crate.edit}</a>
				{:else if edit === 'locked'}
					<button
						type="button"
						class="lnk lk"
						aria-label={t.crate.editLocked(hostName)}
						onclick={() => openLocked('crates')}><Lock aria-hidden="true" />{t.crate.edit}</button
					>
				{:else}
					<button type="button" class="lnk" disabled aria-describedby={offId}>{t.crate.edit}</button>
					<span id={offId} class="sub off"><Wifi aria-hidden="true" />{t.nowbar.reconnecting}</span>
				{/if}
			</div>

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
			{:else}
				<div data-region="browse-empty">
					<EmptyCard icon={Music} title={t.browse.noneReady.title} body={t.browse.noneReady.body}>
						{#snippet actions()}
							<Button variant="primary" size="tap" onclick={() => show('all')}>{t.browse.noneReady.action}</Button>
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
	@media (width > 37.5em) {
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
	/* The by line, pulled up `space.md` under the title (§3.2); at 320 it wraps chip, then the words, then the link. */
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
		opacity: 0.5;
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
		/* Two rows side by side are one height, as the prototype's grid items stretch (as See all's). */
		.rows > li {
			display: grid;
		}
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
	}
</style>
