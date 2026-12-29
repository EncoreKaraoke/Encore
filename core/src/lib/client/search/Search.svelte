<!-- G-06 Search: the tab's header (ENC-NGSH-001), the field, then before typing your recent and tonight's searches, else the results
  in three groups: Ready tonight, Not ready yet (the online part, from 3 characters) and Can't make tonight, or the
  no-match card with the crates. Each settled query replaces the entry's URL (`?q=`), so typing adds no history and Back
  leaves Search. Add is G-05's (the tick, the toast with your place, Undo).
  A row's body pushes the Song page. A query settled on a banned top row opens the banned-song popup once (D-49, §12).
  ENC-NGSR-001 (NG-040): on a phone the header and field sit in Room's hero with the crates as scopes under the field,
  and Keywords follow Searched tonight. A scope (a crate, a keyword, Sung before) lists its songs, and a query narrows
  them.
  On the canvas (ENC-NGW-007, wide.md §4) the top band's field is this page's, so its own row gives way, and the
  states sit under the band as a warn plate (didn't load, online paused) or the no-match line with its Try chips. Its
  one chip row leads with Songs and Artists, then the crates as scopes; a banned top row is a toast, not the popup. -->

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { goto, invalidateAll, replaceState } from '$app/navigation';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { songOf, type Crate, type CrateSummary, type Media, type ShelfPage, type Song } from '$lib/party/phone-view';
	import EncHero from '$lib/components/enc/hero/EncHero.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import { artistsOf, inScope, keywordsOf, scopeOf, withScope, type Scope } from './scope';
	import { party } from '$lib/party/store.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { request } from '$lib/party/api';
	import type { SongView } from '$lib/party/types';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { openReportHere } from '$lib/client/shell/history.svelte';
	import { pushTo } from '$lib/client/shell/push/push';
	import SongRow from '$lib/components/enc/song-row/SongRow.svelte';
	import EncPopover from '$lib/components/enc/popover/EncPopover.svelte';
	import type { RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import { SONG_ROW_WORDS } from '$lib/copy/kit';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import { songViewOf } from '$lib/party/song-view';
	import { Button } from '$lib/components/ui/button';
	import { Spinner } from '$lib/components/ui/spinner';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import SearchField from '$lib/components/enc/search/SearchField.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import TabHeader from '$lib/client/nav/TabHeader.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import { QueryShame, shamePopup } from '$lib/client/shame/shame.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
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

	// The crates, for the hero's scopes and the no-match chips (D-09: guests get the ones with 3+ ready).
	let crates = $state<CrateSummary[]>([]);
	// ENC-NGSR-001: the ready library, for Keywords (`facets.tags`) and a keyword's songs (`tags`), one read a visit.
	// shortcut: the whole library on each visit (~100 KB gzipped at 500 songs); a facets-only read if it shows.
	type Library = {
		library: Media[];
		tags: Record<string, string[]>;
		facets: { tags: { tag: string; count: number }[] };
	};
	let lib = $state<Library | null>(null);
	let libFailed = $state(false);
	const loadLib = () => {
		libFailed = false;
		void request<Library>('/api/library').then((r) => (r.ok ? (lib = r.data) : (libFailed = true)));
	};
	let scope = $state<Scope | null>(scopeOf(here().searchParams));
	// The query a scope narrows by: the field's, settled.
	let query = $state(untrack(() => value));
	// The field: this page's own, or on the canvas the top band's.
	const field = () =>
		(canvas ? document.querySelector('[data-region="top-band"]') : root)?.querySelector<HTMLInputElement>(
			'[data-region="search-bar"] input'
		) ?? null;
	onMount(() => {
		if (!scope) void run.set(value);
		void request<CrateSummary[]>('/api/room/crates').then((r) => r.ok && (crates = r.data));
		loadLib();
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
	// ENC-NGSR-003 (AT-SR-07): a result pushes the Song page in Search; on the canvas it is a centre page (ENC-NGW-008).
	const open = (id: string): void => pushTo(resolve('/(client)/search/song/[mediaId]', { mediaId: id }));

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
		// The canvas says it as the toast (r6 spot-banned), naming the song in the row's words; a phone keeps the popup.
		if (canvas)
			toast.action(`${top.title}: ${s.row.banned}`, { label: t.line.minePick, onaction: () => void pick('') });
		else void shamePopup.show({ shame: top.shame, title: top.title, returnTo: field(), onPick: () => void pick('') });
	});
	const gone = (x: { id: string }) => hidden?.q === run.q && hidden.id === x.id;

	/** A settled query: run it, and write it to this entry's URL (no new entry, G-06 §6). */
	function settle(raw: string) {
		const q = cleanQ(raw);
		clearTimeout(shameTimer);
		shameTimer = setTimeout(() => (settled = q), SHAME_AFTER_MS);
		// Enter may have run it already.
		if (q === query) return;
		query = q;
		// In a scope the query narrows its songs here; the search runs once the scope goes.
		if (!scope) void run.set(q);
		const url = here();
		if (q) url.searchParams.set('q', q);
		else url.searchParams.delete('q');
		// This page's own URL with only `?q=` changed, so there is no route to resolve.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(url, page.state);
	}
	/** ENC-NGSR-001: narrow to a scope, or none (its chip's ✕), in this entry's URL as `?q=` is. */
	function setScope(next: Scope | null) {
		scope = next;
		// A page opened on a scope never ran its search, so clearing it runs it even for the same (empty) query.
		const never = run.suggest.status === 'idle' && run.library.status === 'idle';
		if (!next && (run.q !== query || never)) void run.set(query);
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(withScope(here(), next), page.state);
		field()?.focus();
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
		const scoped = listed.status === 'ok' ? listed.songs : [];
		return party.hold([...lib, ...web, ...scoped].map((x) => x.id));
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

	// ENC-NGSR-001: a scope's songs. A crate and Sung before are read when picked; a keyword's are the library's.
	type Listed =
		| { status: 'loading' }
		| { status: 'error' }
		| { status: 'ok'; songs: Song[]; total: number; name?: string; ready?: number };
	let read = $state<{ key: string; list: Listed }>({ key: '', list: { status: 'loading' } });
	let readAgain = $state(0);
	const keyOf = (x: Scope) => (x.kind === 'crate' ? `crate:${x.id}` : x.kind === 'tag' ? `tag:${x.tag}` : 'sung');
	$effect(() => {
		const x = scope;
		void readAgain;
		if (!x || x.kind === 'tag') return;
		const key = keyOf(x);
		const ctl = new AbortController();
		read = { key, list: { status: 'loading' } };
		const path =
			x.kind === 'crate' ? `/api/room/crates/${encodeURIComponent(x.id)}` : '/api/room/shelves/you-sang-last-time';
		void request<Crate | ShelfPage>(path, { signal: ctl.signal }).then((r) => {
			if (ctl.signal.aborted) return;
			if (!r.ok) return void (read = { key, list: { status: 'error' } });
			const total = 'total' in r.data ? r.data.total : r.data.songs.length;
			// The crate itself names its chip and head, so one the guest list leaves out (under 3 ready) does too.
			const crate = 'items' in r.data ? { name: r.data.name, ready: r.data.readyNow } : {};
			read = { key, list: { status: 'ok', songs: r.data.songs, total, ...crate } };
		});
		return () => ctl.abort();
	});
	const listed = $derived.by((): Listed => {
		if (!scope) return { status: 'loading' };
		if (scope.kind !== 'tag') return read.key === keyOf(scope) ? read.list : { status: 'loading' };
		if (!lib) return libFailed ? { status: 'error' } : { status: 'loading' };
		const tag = scope.tag;
		const songs = lib.library.filter((m) => lib?.tags[m.id]?.includes(tag)).map((m) => songOf(m));
		return { status: 'ok', songs, total: songs.length };
	});
	// The crate's name and ready count: the read crate's, else the list's while it loads.
	const scopeCrate = $derived.by(() => {
		if (scope?.kind !== 'crate') return undefined;
		const id = scope.id;
		const c = crates.find((c) => c.id === id);
		return listed.status === 'ok' && listed.name !== undefined
			? { name: listed.name, ready: listed.ready ?? 0 }
			: c && { name: c.name, ready: c.readyNow };
	});
	/** The scope's chip: "In Duets", "80s", "Sung before". */
	const scopeLabel = (x: Scope) =>
		x.kind === 'crate' ? s.scope.crate(scopeCrate?.name ?? '') : x.kind === 'tag' ? x.tag : s.sungBefore;
	/** The list's head: "Duets · 12 ready", "2 found in Duets", "30 songs", "2 found". */
	const scopeHead = (x: Scope, shown: number, total: number) => {
		const name = scopeCrate?.name ?? '';
		if (x.kind === 'crate')
			return query ? s.scope.foundIn(shown, name) : s.scope.crateHead(name, scopeCrate?.ready ?? 0);
		return query ? s.group.found(shown) : s.scope.songs(total);
	};
	const keywords = $derived(lib ? keywordsOf(lib.facets.tags) : []);
	// The canvas's Songs · Artists (r6 spot-search): Artists lists the results' artists, or with no query the library's,
	// most songs first; one runs as the query (the ⋯ menu's Go to does the same).
	const MODES = [
		{ key: 'songs', label: t.playlist.page.songs },
		{ key: 'artists', label: w.artists }
	] as const;
	let by = $state<(typeof MODES)[number]['key']>('songs');
	const artists = $derived.by(() => {
		const g = groups;
		const list = run.q ? [...g.ready, ...g.prep, ...g.online, ...g.cant] : (lib?.library ?? []).map((m) => songOf(m));
		return artistsOf(list.map((x) => x.artist));
	});
	/** The online group's head: "Online · 12" once it answered, else what it's doing. */
	function onlineHead(status: string, prep: number, found: number): string {
		if (prep) return s.group.online;
		if (status === 'ok') return s.onlineCount(found);
		return status === 'offline' ? s.group.offline : s.group.online;
	}
	function byArtist(name: string) {
		by = 'songs';
		void pick(name);
	}
	const card = (song: SongView) => ({
		song,
		added: songs.added.has(song.id),
		mine: songs.mine.has(song.id)
	});

	// ENC-NGSR-002: the phone's flat rows. A banned song (its shame) has no Add, so its row neither swipes nor adds.
	const banned = $derived.by(() => {
		const lib = view.library.status === 'ok' ? [...view.library.data.ready, ...view.library.data.cant] : [];
		const web = view.online.status === 'ok' ? view.online.data.online : [];
		const scoped = listed.status === 'ok' ? listed.songs : [];
		return new Set([...lib, ...web, ...scoped].filter((x) => x.shame).map((x) => x.id));
	});
	// AT-SR-05: offline, online results pause and it is said once: in the hero on a phone, on the canvas the plate
	// under the band (r6 spot-paused). The online group then goes unless songs are being made.
	const paused = $derived(view.online.status === 'offline');
	const subOf = (song: SongView) => song.artist;
	// Each row's Add and ⋯ name its own song, so a voice or screen-reader user reaches THIS row's (as the cards do).
	const wordsOf = (song: SongView) => ({
		...SONG_ROW_WORDS,
		add: t.song.add.label(song.title, song.artist),
		menu: t.song.more(song.title)
	});
	function addRow(song: SongView) {
		if (songs.mine.has(song.id)) return songs.dup();
		songs.add(song);
		run.keep();
	}
	let menu = $state<{ song: SongView; opener: HTMLElement } | null>(null);
	/** AT-SR-04: the ⋯ menu. A banned song's has no Add; one already in the line says so. */
	function menuItems(song: SongView): RowMenuItem[] {
		const c = card(song);
		const add: RowMenuItem[] =
			banned.has(song.id) || song.state === 'cant'
				? []
				: [
						{
							label: c.added || c.mine ? s.row.inLine : s.row.add,
							icon: Plus,
							disabled: c.added || c.mine,
							onselect: () => addRow(song)
						}
					];
		return [
			...add,
			// ENC-NGSR-004, ENC-NGW-008: Save and Sing it with someone are pages the song pushes, centre pages on the canvas.
			{
				label: t.turn.yours.save,
				icon: Heart,
				onselect: () => pushTo(resolve('/(client)/search/song/[mediaId]/save', { mediaId: song.id }))
			},
			{
				label: t.duet.who.label,
				icon: Duet,
				onselect: () => pushTo(resolve('/(client)/search/song/[mediaId]/duet', { mediaId: song.id }))
			},
			{ label: s.menu.artist(song.artist), icon: User, onselect: () => void pick(song.artist) },
			{ label: t.song.page.report, icon: Alert, onselect: () => openReportHere(song.id), apart: true }
		];
	}
</script>

<main class="search" class:canvas={canvas} class:phone={!canvas} data-region="search" bind:this={root}>
	{#if canvas}<h1 class="vh">{t.browse.search}</h1>
		<!-- The scope in use as its chip, so it can be seen and cleared; else Songs · Artists and the crates (r6 spot-search). -->
		{#if scope}{@render scopes()}{:else}{@render lead()}{/if}
	{:else}
		<!-- ENC-NGSH-001: Search is a tab, so its header is the tab's (the avatar to Profile), with no Back.
		  ENC-NGSR-001 (NG-040 §2, §4): in Room's hero, the field in it, then the crates as scopes, or the one in use. -->
		<EncHero>
			<div class="hero" data-region="search-hero">
				<TabHeader title={t.nav.search} />
				{@render bar()}
				{#if paused && !scope}
					<!-- AT-SR-05: one slim line, not a live region (#5253); the shell's connection line says why. A scoped list
					  has no online group, so its chip (the way out) stays. -->
					<p class="paused" data-region="online-paused">{s.paused}</p>
				{:else}
					{@render scopes()}
				{/if}
			</div>
		</EncHero>
	{/if}

	<div class="bd">
		{#if scope}
			{@render scoped(scope)}
		{:else if canvas && by === 'artists'}
			{@render artistList()}
		{:else if !run.q}
			<div class="suggest" data-region="search-suggest">
				{#if run.suggest.status === 'ok'}
					{#each [{ head: s.recent, list: run.suggest.data.recent, icon: !canvas }, { head: s.tonight, list: run.suggest.data.tonight, icon: false }] as g (g.head)}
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
				{#if keywords.length || party.me}
					<!-- NG-040 §3, §5: Sung before first, then the library's tags. -->
					<section data-region="search-keywords">
						<h2 class="grp">{s.keywords}</h2>
						<ul class="chips">
							{#if party.me}
								<li>
									<button type="button" class="chip" onclick={() => setScope({ kind: 'sung' })}>{s.sungBefore}</button>
								</li>
							{/if}
							{#each keywords as tag (tag)}
								<li>
									<button type="button" class="chip" onclick={() => setScope({ kind: 'tag', tag })}>{tag}</button>
								</li>
							{/each}
						</ul>
					</section>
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
					<div class="results" data-region="search-results">
						<!-- The canvas: online paused is the plate under the band, over the songs here (r6 spot-paused). Not a live
						  region either (#5253). -->
						{#if canvas && paused}<p class="note warn-plate" data-region="online-paused">{s.paused}</p>{/if}
						{#if g.ready.length}
							<!-- "{n} found" heads Ready tonight and counts its songs (app.js `searchResults`; `groupsOf`). -->
							<section data-group="ready">
								<h2 class="grp">{s.library(g.found)}</h2>
								{@render rows(views(g.ready))}
							</section>
						{/if}
						<!-- The group is there with library songs still being made, or once the online part has looked past the
						  grace, offline, on error, or with songs; a quick or empty answer leaves no head, so nothing below it moves
						  (tenet 3). -->
						{#if g.prep.length || (!paused && (view.online.status === 'loading' ? looking : view.online.status !== 'idle' && !(view.online.status === 'ok' && !g.online.length)))}
							<section data-group="online">
								<h2 class="grp">
									{onlineHead(view.online.status, g.prep.length, g.online.length)}
									<!-- Open for songs still being made, the head waits out the grace too (CLAIM 12). -->
									{#if view.online.status === 'loading' && looking}
										<Spinner aria-hidden="true" role="presentation" /><small>{s.looking}</small>
									{/if}
								</h2>
								{#if g.prep.length}{@render rows(views(g.prep))}{/if}
								{#if paused}
									<!-- The hero (a phone) or the plate above (the canvas) says it. -->
								{:else if view.online.status === 'error'}
									<p class="note" class:warn-plate={canvas}>{s.onlineError}</p>
								{:else if g.online.length}
									{@render rows(onlineViews(g.online))}
									<!-- NEW-04: the next page's skeleton rows, Load more while there is one, and "That's all" once paged
									  to the end; one page with no next says nothing more. -->
									{#if run.more.status === 'loading'}
										<SkeletonRows count={3} sub={false} />
									{:else if view.online.status === 'ok' && view.online.data.next}
										<div class="more">
											<Button variant="secondary" size="tap" onclick={() => void run.loadMore()}>{s.loadMore}</Button>
										</div>
									{:else if run.more.paged}
										<p class="end" data-region="online-end">{s.end}</p>
									{/if}
								{/if}
							</section>
						{/if}
						{#if g.cant.length}
							<section data-group="cant">
								<h2 class="grp">{t.song.tag.cant}</h2>
								<!-- Can't make tonight: no Add to swipe to, so these stay cards on a phone too. -->
								{@render cards(cantViews(g.cant))}
							</section>
						{/if}
					</div>
				{/if}
			</Loading>
		{/if}
	</div>
</main>

{#if menu}
	{@const m = menu}
	<EncPopover label={s.row.menu} items={menuItems(m.song)} opener={m.opener} onclose={() => (menu = null)} />
{/if}

{#snippet bar()}
	<div class="top" data-region="search-bar" role="presentation" onkeydown={onkeydown}>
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
	</div>
{/snippet}

{#snippet scopes()}
	{#if scope}
		{@const label = scopeLabel(scope)}
		<div class="scopes" data-region="search-scope">
			<button type="button" class="chip on" aria-label={s.scope.remove(label)} onclick={() => setScope(null)}
				>{label}<Close aria-hidden="true" /></button
			>
		</div>
	{:else if crates.length}
		<!-- NG-040 §4: the crates scroll sideways under the field; one narrows the search to its songs. -->
		<div class="scopes scroll" data-region="search-crates">
			<span class="mut" aria-hidden="true">{s.inCrate}</span>
			<ul class="chips" aria-label={s.inCrate}>
				{#each crates as c (c.id)}
					<li>
						<button type="button" class="chip" onclick={() => setScope({ kind: 'crate', id: c.id })}>{c.name}</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{/snippet}

{#snippet scoped(x: Scope)}
	<Loading pending={listed.status === 'loading'} label={t.state.loading.generic} shape="rows" count={5}>
		{#if listed.status === 'error'}
			<div class="error" role="alert">
				<p>{s.error}</p>
				<span
					><Button
						variant="secondary"
						size="tap"
						onclick={() => {
							field()?.focus();
							if (x.kind === 'tag') loadLib();
							else readAgain++;
						}}>{t.state.tryAgain}</Button
					></span
				>
			</div>
		{:else if listed.status === 'ok'}
			{@const shown = inScope(listed.songs, query)}
			<section class="results" data-region="search-scoped">
				<h2 class="grp">{scopeHead(x, shown.length, listed.total)}</h2>
				{#if shown.length}{@render rows(views(shown))}{/if}
			</section>
		{/if}
	</Loading>
{/snippet}

{#snippet rows(list: SongView[])}
	<!-- ENC-NGSR-002 (NG-059, NG-060): flat rows, swipe to add, the ⋯ song menu; the canvas's too (r6 spot-search). Offline
	  no row swipes. -->
	<div class="flat">
		{#each list as song, i (song.id)}
			{@const c = card(song)}
			<!-- #4599: a song that failed to make while shown has no Add, so it turns into the card that says so. -->
			{#if song.state === 'cant'}
				{@render cards([song])}
			{:else}
				<SongRow
					song={song}
					sub={subOf(song)}
					words={wordsOf(song)}
					status={banned.has(song.id) ? 'banned' : c.added || c.mine ? 'inline' : 'ready'}
					offline={!online()}
					peek={i === 0}
					onopen={() => open(song.id)}
					onadd={() => addRow(song)}
					onmore={(opener) => (menu = { song, opener })}
					menuOpen={menu?.song.id === song.id}
				/>
			{/if}
		{/each}
	</div>
{/snippet}

{#snippet lead()}
	<!-- The canvas's one chip row (r6 spot-search): Songs · Artists, then the crates as scopes, fading at the edge. -->
	<div class="scopes scroll fade" data-region="search-crates">
		<ul class="chips">
			{#each MODES as m (m.key)}
				<li>
					<button
						type="button"
						class="chip"
						class:on={by === m.key}
						aria-pressed={by === m.key}
						onclick={() => {
							by = m.key;
							field()?.focus();
						}}>{m.label}</button
					>
				</li>
			{/each}
			{#each crates as c (c.id)}
				<li>
					<button type="button" class="chip" onclick={() => setScope({ kind: 'crate', id: c.id })}>{c.name}</button>
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

{#snippet artistList()}
	<section class="results" data-region="search-artists">
		<h2 class="grp">{w.artists}</h2>
		<!-- A query with no songs has no artists: the Songs results' no-match line (#6286). -->
		{#if run.q && !artists.length && noMatch(view, stateNow, keepRow)}
			<div class="nomatch" data-region="search-empty"><h2>{w.noMatch(view.q)}</h2></div>
		{/if}
		<ul class="artists">
			{#each artists as a (a.name)}
				<li>
					<button type="button" class="artist" onclick={() => byArtist(a.name)}
						><b>{a.name}</b><small>{s.scope.songs(a.count)}</small></button
					>
				</li>
			{/each}
		</ul>
	</section>
{/snippet}

{#snippet cards(list: SongView[])}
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
	/* ENC-NGSR-001: the hero starts at the top edge; it brings its own inset. */
	.search.phone {
		padding-block-start: 0;
	}
	.hero {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-md);
	}
	.scopes {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	/* The crates scroll sideways, out to the screen's edge (proto `.chips.scroll`). */
	.scopes.scroll {
		margin-inline-end: calc(-1 * var(--enc-space-base));
		overflow-x: auto;
		scrollbar-width: none;
	}
	.scopes.scroll .chips {
		flex-wrap: nowrap;
	}
	.scopes.scroll .chip {
		white-space: nowrap;
	}
	.scopes .mut {
		flex: none;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.chip.on {
		border-color: var(--enc-color-accent-primary);
		background: var(--enc-color-accent-primary);
		color: var(--enc-color-text-on-neon);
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
	/* ENC-NGSR-002 (NG-059): flat rows, hairline-split by the row itself, out to the screen's edge: the row pads its
	   own content, so its art lines up with the group's head. */
	.flat {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		margin-inline: calc(-1 * var(--enc-space-base));
	}
	/* AT-SR-05: the one slim paused line under the field. */
	.paused {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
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
	.note {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* NEW-04: Load more is the column's width, as the prototype's `.btn.w`; "That's all" is centred and quiet. */
	.more {
		display: grid;
		margin-block: var(--enc-space-md);
	}
	.end {
		margin-block: var(--enc-space-md);
		text-align: center;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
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
	/* The canvas's chip row (r6 `.chips.scroll.fade`): it ends in the column, so it fades out there, and only the
	   mask's alpha counts, so any opaque colour does. */
	.canvas .scopes.scroll {
		margin-inline-end: 0;
	}
	.fade {
		mask-image: linear-gradient(to left, transparent, var(--enc-color-text-primary) calc(3 * var(--enc-space-base)));
	}
	/* The canvas pads nothing, so its flat rows sit in the column as they are. */
	.canvas .flat {
		margin-inline: 0;
	}
	/* Songs · Artists: the artists in the results, each a tap that searches them. */
	.artists {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-phone) * 0.6)), 1fr));
		gap: var(--enc-space-2xs) var(--enc-space-md);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.artist {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-md);
		border: 0;
		border-block-end: var(--enc-border-line) solid var(--enc-color-border-subtle);
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.artist small {
		flex: none;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The canvas's chip and result heads (r6 `.sh`, `.lab`): small caps. */
	.canvas .grp,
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
