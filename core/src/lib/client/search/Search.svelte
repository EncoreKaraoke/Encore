<!-- G-06 Search: the top row (Back, the field), then before typing your recent and tonight's searches, else the results
  in three groups: Ready tonight, Not ready yet (the online part, from 3 characters) and Can't make tonight, or the
  no-match card with the crates. Each settled query replaces the entry's URL (`?q=`), so typing adds no history and Back
  leaves Search. Add is G-05's (the tick, the toast with your place, Undo).
  A row's body opens G-10's sheet. A query settled on a banned top row opens the banned-song popup once (D-49, §12).
  On the canvas (ENC-NGW-007, wide.md §4) the top band's field is this page's, so its own row gives way, and the
  states sit under the band as a warn plate (didn't load, online paused) or the no-match line with its Try chips. -->
<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { goto, invalidateAll, replaceState } from '$app/navigation';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import type { CrateSummary, Song } from '$lib/party/phone-view';
	import { party } from '$lib/party/store.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { request } from '$lib/party/api';
	import type { SongView } from '$lib/party/types';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { openSongSheet } from '$lib/client/shell/history.svelte';
	import { pushTo } from '$lib/client/shell/push/push';
	import { songViewOf } from '$lib/party/song-view';
	import { Button } from '$lib/components/ui/button';
	import { Spinner } from '$lib/components/ui/spinner';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SearchField from '$lib/components/enc/search/SearchField.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import { QueryShame, shamePopup } from '$lib/client/shame/shame.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { bandSearch } from '$lib/client/wide/band-search.svelte';
	import { Q_MAX, SearchRun, cleanQ, groupsOf, holding, noMatch, topRow, type Shown } from './query.svelte';

	const s = t.search;
	const w = t.wide.find;
	const canvas = $derived(layout.canvas);
	// G-06 §5: offline is the socket down for 3 s, S-01's own count (#4911). A cold load's `connecting` is not: the
	// library part is plain HTTP, so it runs at once.
	const online = () => connectionBanner.showFor !== 'offline';
	const run = new SearchRun({ get: (path, signal) => request(path, { signal }), isOnline: online });
	const songs = new AddSong();
	// The results as drawn: the last answered ones stay while the next key's are on their way (§11). The banned-song popup
	// reads `run` itself, so it never asks about a held row.
	let held: Shown = { q: '', library: { status: 'idle' }, online: { status: 'idle' } };
	const view = $derived.by(() => (held = holding(held, { q: run.q, library: run.library, online: run.online })));

	// The address bar, not page.url: a shallow replaceState leaves page.url as the entry's first URL, and Back then
	// Forward navigates to that one, so only `location` still has this entry's `?q=`.
	const here = () => new URL(browser ? location.href : page.url);
	let value = $state(cleanQ(here().searchParams.get('q') ?? ''));
	let root: HTMLElement | undefined = $state();

	// The crates, for the "Or try a crate" links and the no-match chips (D-09: guests get the ones with 3+ ready).
	let crates = $state<CrateSummary[]>([]);
	// The field: this page's own, or on the canvas the top band's.
	const field = () =>
		(canvas ? document.querySelector('[data-region="top-band"]') : root)?.querySelector<HTMLInputElement>(
			'[data-region="search-bar"] input'
		) ?? null;
	onMount(() => {
		void run.set(value);
		void request<CrateSummary[]>('/api/room/crates').then((r) => r.ok && (crates = r.data));
		// G-06 §6: on arrival focus is in the field (the keyboard comes up on a phone).
		field()?.focus();
		return () => run.stop();
	});

	// The canvas: the band's field reports here while this is the page. Keys typed there before this page came up are
	// its first query.
	$effect(() => {
		if (!canvas) return;
		return untrack(() => {
			const early = cleanQ(bandSearch.value);
			if (!value && early) pick(early);
			return bandSearch.attach(
				{
					input: (q) => {
						value = q;
						settle(q);
					},
					keydown: (e) => {
						value = bandSearch.value;
						onkeydown(e);
					}
				},
				value
			);
		});
	});

	// G-06 §7: a session gone mid-search (`not_joined`) re-runs the layout, whose guard sends this phone to Join.
	$effect(() => {
		if (run.library.status === 'error' && run.library.code === 'not_joined') void invalidateAll();
	});

	// Back to the entry before only when it is the app's own; else Discover in this entry's place.
	function back() {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/'), { replaceState: true });
	}
	// ENC-NGSR-003 (AT-SR-07): a phone pushes the Song page in Search; the canvas keeps G-10's sheet.
	function open(id: string): void {
		if (canvas) openSongSheet(id);
		else pushTo(resolve('/(client)/search/song/[mediaId]', { mediaId: id }));
	}
	// #5001: named for where it goes; history isn't there on the server, so it is read once mounted.
	let backLabel = $state<string>(t.browse.back);
	$effect(() => void (backLabel = hasAppEntryBefore() ? t.nav.back : t.browse.back));

	// G-06 §12: a query counts as settled for the banned-song popup 600 ms after the last key (the field reports 150 ms
	// after it), or at once on Enter or from the URL. Once per query; the banned row then leaves this query's results.
	const SHAME_AFTER_MS = 600 - 150;
	const shame = new QueryShame();
	let settled = $state(untrack(() => value));
	let shameTimer: ReturnType<typeof setTimeout> | undefined;
	let hidden = $state<{ q: string; id: string } | null>(null);
	$effect(() => () => clearTimeout(shameTimer));
	$effect(() => {
		const q = run.q;
		// The store's states, as the groups are drawn by them (a song that started or finished making moved).
		const top = topRow(run, (s) => live(s).state);
		// Every settled query reaches QueryShame, an empty one included, so settling back on the banned one reopens it.
		if (settled !== q || !shame.settle(q, top ?? undefined) || !top?.shame) return;
		hidden = { q, id: top.id };
		void shamePopup.show({ shame: top.shame, title: top.title, returnTo: field(), onPick: () => void pick('') });
	});
	const gone = (x: { id: string }) => hidden?.q === run.q && hidden.id === x.id;

	/** A settled query: run it, and write it to this entry's URL (no new entry, G-06 §6). */
	function settle(raw: string) {
		const q = cleanQ(raw);
		clearTimeout(shameTimer);
		shameTimer = setTimeout(() => (settled = q), SHAME_AFTER_MS);
		// Enter may have run it already.
		if (q === run.q) return;
		void run.set(q);
		const url = here();
		if (q) url.searchParams.set('q', q);
		else url.searchParams.delete('q');
		// This page's own URL with only `?q=` changed, so there is no route to resolve.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(url, page.state);
	}
	async function pick(q: string) {
		value = q;
		if (canvas) bandSearch.value = q;
		settle(q);
		await tick();
		const input = field();
		input?.focus();
		input?.setSelectionRange(q.length, q.length);
	}
	function onkeydown(e: KeyboardEvent) {
		// G-06 §6: Escape in an empty field goes back; Enter blurs (the keyboard goes down, the results stay).
		if (e.key === 'Escape' && !value) back();
		if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
			// Enter settles at once, before the field's own report.
			settle(value);
			clearTimeout(shameTimer);
			settled = cleanQ(value);
			e.target.blur();
		}
	}

	// Tenet 2's 300 ms grace: the online part's spinner and "Looking" show only once it has looked that long, so an
	// answer that comes back sooner flashes no indicator (CLAIM 12).
	const LOOKING_GRACE_MS = 300;
	let looking = $state(false);
	$effect(() => {
		if (view.online.status !== 'loading') return void (looking = false);
		const id = setTimeout(() => (looking = true), LOOKING_GRACE_MS);
		return () => clearTimeout(id);
	});

	// Offline, the online part says it waits and the library rows stay; back online, the query runs again. An empty
	// field asks for its chips then too: a page that mounted offline skipped the first ask.
	let wasOnline = online();
	$effect(() => {
		const now = online();
		if (!now && wasOnline) run.wentOffline();
		if (now && !wasOnline) void run.retry();
		wasOnline = now;
	});

	// #4599: a song.upsert re-renders its card, as on See all: the store's state wins while the results hold the song,
	// so a song that fails to make stops saying it's getting ready.
	$effect(() => {
		const lib = view.library.status === 'ok' ? [...view.library.data.ready, ...view.library.data.cant] : [];
		const web = view.online.status === 'ok' ? view.online.data.online : [];
		return party.hold([...lib, ...web].map((x) => x.id));
	});
	const live = (s: Song): Song => {
		const now = party.songs.get(s.id);
		return now ? { ...s, state: now.state } : s;
	};
	const views = (list: Song[]) => list.map(live).map(songViewOf);
	// #4652: the group's head says "Can't make tonight" once, so its rows carry no Can't make tag.
	const cantViews = (list: Song[]) =>
		views(list).map((v): SongView => ({ ...v, tags: v.tags.filter((g) => g.label !== t.song.tag.cant) }));
	// #5160: each row still to be made wears its own clock tag ("7 min"), so the head says no time.
	const onlineViews = (list: Song[]) => views(list).map((v): SongView => ({ ...v, online: true }));
	// The groups by each song's state now (live, so a song that finishes moves up), without the hidden banned row.
	const stateNow = (s: Song) => live(s).state;
	const keepRow = (x: Song) => !gone(x);
	const groups = $derived(groupsOf(view, stateNow, keepRow));
	const card = (song: SongView) => ({
		song,
		added: songs.added.has(song.id),
		mine: songs.mine.has(song.id)
	});
</script>

<main class="search" class:canvas={canvas} data-region="search" bind:this={root}>
	<h1 class="vh">{t.browse.search}</h1>
	{#if !canvas}<div class="top" data-region="search-bar" role="presentation" onkeydown={onkeydown}>
			<Button variant="secondary" size="icon" aria-label={backLabel} onclick={back}><Back aria-hidden="true" /></Button>
			<div class="field">
				<SearchField
					bind:value={value}
					mode="field"
					type="search"
					placeholder={s.placeholder}
					clearLabel={s.clear}
					maxlength={Q_MAX}
					oninput={settle}
					onclear={() => settle('')}
				/>
			</div>
		</div>{/if}

	<div class="bd">
		{#if !run.q}
			<div class="suggest" data-region="search-suggest">
				{#if run.suggest.status === 'ok'}
					{#each [{ head: canvas ? w.recent : s.recent, list: run.suggest.data.recent, icon: !canvas }, { head: canvas ? w.tonight : s.tonight, list: run.suggest.data.tonight, icon: false }] as g (g.head)}
						{#if g.list.length}
							<section>
								<h2 class="grp">{g.head}</h2>
								<ul class="chips">
									{#each g.list as q (q)}
										<li>
											<button type="button" class="chip" onclick={() => pick(q)}
												>{#if g.icon}<Clock aria-hidden="true" />{/if}{q}</button
											>
										</li>
									{/each}
								</ul>
							</section>
						{/if}
					{/each}
				{/if}
				<!-- The canvas's focused field shows the chips alone (r6 spot-focus). -->
				{#if crates.length && !canvas}
					<p class="try">
						{s.tryCrate}
						<!-- Three, on one line at 320 (the prototype's three, app.js `SCR.search`); no match lists every crate. -->
						{#each crates.slice(0, 3) as c (c.id)}
							<a href={resolve(`/crates/${c.id}`)}>{c.name}</a>
						{/each}
					</p>
				{/if}
			</div>
		{:else}
			<Loading pending={view.library.status === 'loading'} label={t.state.loading.generic} shape="rows" count={5}>
				{#if view.library.status === 'error'}
					<!-- The canvas: a warn plate under the band, its Try again at the end (r6 spot-searcherr). -->
					<div class="error" class:warn-plate={canvas} role="alert">
						<p>{canvas ? w.error : s.error}</p>
						<span
							><Button
								variant={canvas ? 'quiet' : 'secondary'}
								size="tap"
								onclick={() => {
									// #4999: the field, as on arrival (§6), so focus never falls to the page as this line goes.
									field()?.focus();
									void run.retry();
								}}>{t.state.tryAgain}</Button
							></span
						>
					</div>
				{:else if canvas && noMatch(view, stateNow, keepRow)}
					<!-- The canvas: the line and the crates to Try (r6 spot-nomatch). -->
					<div class="nomatch" data-region="search-empty">
						<h2>{w.noMatch(view.q)}</h2>
						{#if crates.length}
							<section>
								<h3 class="grp">{w.try}</h3>
								<ul class="chips">
									{#each crates as c (c.id)}
										<li><a class="chip" href={resolve(`/crates/${c.id}`)}>{c.name}</a></li>
									{/each}
								</ul>
							</section>
						{/if}
						{#if view.online.status === 'error'}<p class="note warn-plate">{s.onlineError}</p>{/if}
					</div>
				{:else if noMatch(view, stateNow, keepRow)}
					<div data-region="search-empty">
						<EmptyCard title={s.empty.title(view.q)} body={s.empty.body}>
							{#snippet actions()}
								<ul class="chips">
									{#each crates as c (c.id)}
										<!-- The crate's mark, as the prototype's no-match chips wear it (app.js `searchResults`). -->
										<li><a class="chip" href={resolve(`/crates/${c.id}`)}><Host aria-hidden="true" />{c.name}</a></li>
									{/each}
								</ul>
							{/snippet}
						</EmptyCard>
						<!-- Online search failed too (#5319): the card stays, and its note says only the box was searched. -->
						{#if view.online.status === 'error'}<p class="note">{s.onlineError}</p>{/if}
					</div>
				{:else}
					{@const g = groups}
					{@const paused = canvas && view.online.status === 'offline'}
					<div class="results" data-region="search-results">
						<!-- The canvas: online paused is the plate under the band, over the songs here (r6 spot-paused). Not a live
						  region either (#5253). -->
						{#if paused}<p class="note warn-plate" data-region="online-paused">{w.paused}</p>{/if}
						{#if g.ready.length}
							<!-- "{n} found" heads Ready tonight and counts its songs (app.js `searchResults`; `groupsOf`). -->
							<section data-group="ready">
								<h2 class="grp">{t.shelf['ready-tonight'].title} <small>{s.group.found(g.found)}</small></h2>
								{@render rows(views(g.ready))}
							</section>
						{/if}
						<!-- The group is there with library songs still being made, or once the online part has looked past the
						  grace, offline, on error, or with songs; a quick or empty answer leaves no head, so nothing below it moves
						  (tenet 3). -->
						{#if g.prep.length || (view.online.status === 'loading' ? looking : view.online.status !== 'idle' && !paused && !(view.online.status === 'ok' && !g.online.length))}
							<section data-group="online">
								<h2 class="grp">
									{view.online.status === 'offline' && !g.prep.length ? s.group.offline : s.group.online}
									<!-- Open for songs still being made, the head waits out the grace too (CLAIM 12). -->
									{#if view.online.status === 'loading' && looking}
										<Spinner aria-hidden="true" role="presentation" /><small>{s.looking}</small>
									{/if}
								</h2>
								{#if g.prep.length}{@render rows(views(g.prep))}{/if}
								{#if view.online.status === 'offline'}
									<!-- Not a live region (#5253): the shell's connection line says why, so a lone "Paused" isn't read. On
									  the canvas the plate above says it. -->
									{#if !paused}<p class="plate" data-region="online-paused">
											<Wifi aria-hidden="true" /><span><b>{s.offlineOnline}</b></span>
										</p>{/if}
								{:else if view.online.status === 'error'}
									<p class="note" class:warn-plate={canvas}>{s.onlineError}</p>
								{:else if g.online.length}
									{@render rows(onlineViews(g.online))}
								{/if}
							</section>
						{/if}
						{#if g.cant.length}
							<section data-group="cant">
								<h2 class="grp">{t.song.tag.cant}</h2>
								{@render rows(cantViews(g.cant))}
							</section>
						{/if}
					</div>
				{/if}
			</Loading>
		{/if}
	</div>
</main>

{#snippet rows(list: SongView[])}
	<ul class="rows">
		{#each list as song (song.id)}
			{@const c = card(song)}
			<li>
				<SongCard
					song={c.song}
					layout="row"
					query={view.q}
					added={c.added}
					mine={c.mine}
					onopen={open}
					onadd={() => {
						songs.add(song);
						run.keep();
					}}
					onmine={() => songs.dup()}
				/>
			</li>
		{/each}
	</ul>
{/snippet}

<style>
	/* The prototype's `.bd`: the top row scrolls with the page, `gap-lg` down the column. */
	.search {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	/* Tablet: two phones wide, centred (the prototype's tablet `.bd` and `--colw`); wide: the content column. */
	@media (width >= 37.5em) {
		.search {
			--colw: calc(var(--enc-size-phone) * 2);
			padding-inline: max(var(--enc-space-xl), (100% - var(--colw)) / 2);
		}
	}
	@media (width >= 64em) {
		.search {
			--colw: var(--enc-size-content);
		}
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.field {
		flex: 1;
		min-width: 0;
	}
	.bd {
		display: grid;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	/* `minmax(0, 1fr)`: a grid track is otherwise as wide as its widest row's content, so a row whose title can't wrap
	   pushes the column, and its Add button, past the screen (SC 1.4.10). */
	.suggest,
	.results {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
	}
	/* The prototype's `.grp-h` and its `small`, a `<p>` there, so it keeps the body's line height and tracking, not a
	   heading's. */
	.grp {
		line-height: var(--enc-font-line-height-body);
		letter-spacing: normal;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0 0 var(--enc-space-2xs);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
		font-stretch: condensed;
	}
	.grp small {
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-regular);
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.chips` and `.chip`. */
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		font-size: var(--enc-font-size-phone-small);
		text-decoration: none;
		cursor: pointer;
	}
	.chip :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* Not ready yet: the library's songs still being made, then the online part's. */
	.rows + .rows {
		margin-block-start: var(--enc-space-2xs);
	}
	/* Wider than a phone, song lists go two-up (WIDE.md, ENC-WIDE-004). */
	@media (width >= 37.5em) {
		.rows {
			grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-phone) * 0.9)), 1fr));
			gap: var(--enc-space-2xs) var(--enc-space-md);
			min-width: 0;
		}
		/* Two rows side by side are one height, as the prototype's grid items stretch. */
		.rows > li {
			display: grid;
		}
	}
	.try,
	.note {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* Links in a line of text, each a full tap target that doesn't open the line up (the prototype's `a` and `.bd p a`). */
	.try a {
		display: inline-block;
		padding-block: calc((var(--enc-size-tap-min) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		color: var(--enc-color-accent-add);
		text-underline-offset: 0.2em;
	}
	/* The crate links run on one line with a dot between them (G-06 §3). The dot ends the link before it, so a line
	   that wraps ends on one and none starts with it. */
	.try a:not(:last-child)::after {
		content: '·';
		display: inline-block;
		margin-inline: 0.3em;
		color: var(--enc-color-text-secondary);
	}
	/* The offline plate in the online group: S-01's look (G-06 §4). */
	.plate {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
		font-size: var(--enc-font-size-phone-small);
	}
	.plate :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-warn-fg);
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
	}
	/* The canvas: the centre column is the page's width already, and the band over it is the top row. */
	.search.canvas {
		padding: 0 0 var(--enc-space-xl);
		gap: var(--enc-space-md);
	}
	/* The canvas's warn plate under the band (r6 `.plate.warn`): didn't load, online paused, online failed. Scoped to
	   the canvas, so the phone's notes and errors never pick it up. */
	.canvas .warn-plate {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-md);
		margin: 0;
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-2xs) var(--enc-space-lg);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-status-warn-plate);
		color: var(--enc-color-status-warn-fg);
		font-size: var(--enc-font-size-phone-small);
	}
	.canvas .warn-plate p {
		margin: 0;
	}
	.canvas .warn-plate :global(button) {
		border: 0;
		background: none;
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.nomatch {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.nomatch h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
	/* The canvas's chip heads (r6 `.sh`): small caps over the chips. */
	.canvas .suggest .grp,
	.nomatch .grp {
		font-family: var(--enc-font-family-body);
		font-weight: var(--enc-font-weight-regular);
		font-stretch: normal;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
	}
</style>
