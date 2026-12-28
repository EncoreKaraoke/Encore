<!-- C-14 Add songs to a crate (/room/crates/[crateId]/add; ENC-NGSET-006 settings-crate-add): a page pushed from C-13,
  "Add songs to Duets". Empty, it lists the room's history (The room loves, then Sung tonight) without the crate's
  songs; typing searches the library. A row's ＋ adds that song at once, as one `add-many` with its own Undo, and turns
  to a ✓. `locked` says so (C-24); a crate gone goes to C-12 with the gone toast. Offline the ＋ waits. From 3
  characters, online, the search's online part adds songs the box would fetch (needs prep). No sheet (NG-069). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { Crate, SearchLibraryResult, Song } from '$lib/party/phone-view';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import SearchField from '$lib/components/enc/search/SearchField.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { songViewOf } from '$lib/party/song-view';
	import { ONLINE_MIN } from '$lib/client/search/query.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import PickRow from './PickRow.svelte';
	import { historyOf, matchesOf, serverApi, type AddSongsApi } from './add-songs';

	let {
		id,
		load,
		api = serverApi
	}: {
		id: string;
		load: Promise<Crate | null>;
		api?: AddSongsApi;
	} = $props();

	const a = t.room.addSongs;
	let crate = $state<Crate | null>(null);
	let failed = $state(false);
	$effect(() => {
		void load.then((c) => (c ? (crate = c) : (failed = true)));
	});
	// The crate's songs as the page opened: they stay out of the lists, while one added here stays, with its ✓.
	const inCrate = $derived(new Set(crate?.items.map((i) => i.songId) ?? []));
	const offline = $derived(party.connection !== 'online');

	let history = $state<Song[] | null>(null);
	let historyFailed = $state(false);
	async function loadHistory(): Promise<void> {
		historyFailed = false;
		const s = await api.shelves();
		if (s) history = historyOf(s, inCrate);
		else historyFailed = true;
	}
	$effect(() => {
		if (crate && history === null) void loadHistory();
	});

	let q = $state('');
	let found = $state<SearchLibraryResult | null>(null);
	let online = $state<Song[]>([]);
	let onlineFailed = $state(false);
	let searching = $state(false);
	let searchFailed = $state(false);
	let ctl: AbortController | null = null;
	/** The library part answers on its own; the online part, from 3 characters and only online, joins when it lands. */
	async function search(raw: string): Promise<void> {
		q = raw;
		ctl?.abort();
		found = null;
		online = [];
		onlineFailed = false;
		searchFailed = false;
		const query = raw.trim();
		if (!query) return void (searching = false);
		const mine = new AbortController();
		ctl = mine;
		searching = true;
		const onl = query.length >= ONLINE_MIN && !offline ? api.online(query, mine.signal) : null;
		const r = await api.search(query, mine.signal);
		if (ctl !== mine) return;
		searching = false;
		if (r) found = r;
		else searchFailed = true;
		const o = await onl;
		if (ctl !== mine || onl === null) return;
		if (o) online = o;
		else onlineFailed = true;
	}

	const typing = $derived(q.trim() !== '');
	const rows = $derived(typing ? (found ? matchesOf(found, inCrate, online) : []) : (history ?? []));
	const pending = $derived(!crate && !failed ? true : typing ? searching : history === null && !historyFailed);

	// The songs added on this page, and the one on its way.
	let added = $state<string[]>([]);
	let adding = $state<string | null>(null);

	async function add(s: Song): Promise<void> {
		if (!crate || adding) return;
		if (offline) return toast.info(t.state.conn.wait);
		adding = s.id;
		const r = await api.add(crate.id, [s.id]);
		adding = null;
		if (!r.ok) {
			if (r.code === 'locked') return openLocked('crates');
			if (r.code === 'not_found') {
				toast.info(t.room.crateEdit.gone);
				return void (await goto(resolve('/room/crates'), { replaceState: true }));
			}
			return toast.fail(t.state.couldntSave);
		}
		added = [...added, s.id];
		const token = r.undo;
		const crateId = crate.id;
		toast.undo(a.added(1, crate.name), {
			kind: 'local',
			run: () =>
				void api.undo(crateId, token).then((why) => {
					if (why) toast.fail(why === 'undo_expired' ? t.errors.undo_expired : t.state.couldntSave);
					else added = added.filter((x) => x !== s.id);
				})
		});
	}

	/** Esc clears a typed query (§6). */
	function onkeydown(e: KeyboardEvent): void {
		if (e.key !== 'Escape' || !typing) return;
		e.stopPropagation();
		e.preventDefault();
		void search('');
	}
</script>

<RoomShell
	title={crate ? a.title(crate.name) : a.add}
	back={`/room/crates/${encodeURIComponent(id)}`}
	control="crates"
	screen="C-14"
	ownOffline
>
	{#if failed}
		<p class="none" role="alert">{t.state.couldntLoad}</p>
	{:else}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div data-region="crate-search" onkeydown={onkeydown}>
			<!-- No visible label: the placeholder is G-06's "Song or artist", the name "Search songs to add". -->
			<SearchField
				value={q}
				mode="field"
				placeholder={t.search.placeholder}
				clearLabel={t.search.clear}
				ariaLabel={a.searchLabel}
				oninput={(v) => void search(v)}
				onclear={() => void search('')}
			/>
		</div>
		<div class="picks" data-region="crate-picks">
			<p class="heading">{typing ? a.matches : a.history}</p>
			<Loading pending={pending} label={t.state.loading.generic} shape="rows" count={4}>
				{#if (typing && searchFailed) || (!typing && historyFailed)}
					<div class="error" role="alert">
						<p>{t.search.error}</p>
						<span
							><Button variant="secondary" size="tap" onclick={() => void (typing ? search(q) : loadHistory())}
								>{t.state.tryAgain}</Button
							></span
						>
					</div>
				{:else if rows.length}
					<div class="rows" role="group" aria-label={a.groupLabel}>
						{#each rows as s (s.id)}
							<PickRow
								song={songViewOf(s)}
								added={added.includes(s.id)}
								busy={adding === s.id}
								waiting={adding !== null && adding !== s.id}
								query={typing ? q : ''}
								onadd={() => void add(s)}
							/>
						{/each}
					</div>
				{:else}
					<p class="none">{a.none}</p>
				{/if}
				{#if typing && onlineFailed && !searchFailed}<p class="none" role="status">{t.search.onlineError}</p>{/if}
				{#if typing && offline && q.trim().length >= ONLINE_MIN}<p class="none" role="status" data-online-offline>
						{t.search.onlineOffline}
					</p>{/if}
			</Loading>
		</div>
	{/if}
</RoomShell>

<style>
	.picks,
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	p {
		margin: 0;
	}
	.heading {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
	.none,
	.error p {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.error {
		display: grid;
		gap: var(--enc-space-2xs);
		justify-items: start;
	}
</style>
