<!-- C-14 Add songs to a crate (screens/client/C-14): a tall sheet over C-13. Empty, it lists the room's history (The
  room loves, then Sung tonight) without the crate's songs; typing searches the library. Tick songs, by id, so ticks
  survive a new query; the pinned footer adds them in one `add-many` with one Undo. A failed save keeps the sheet and
  its ticks; `locked` or a crate gone closes it, and the page under it says why (`onfail`). Offline the ticks still
  work and Add waits. From 3 characters, online, the search's online part adds songs the box would fetch (needs prep).
  -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { SearchLibraryResult, Song } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import SearchField from '$lib/components/enc/search/SearchField.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { songViewOf } from '$lib/party/song-view';
	import { ONLINE_MIN } from '$lib/client/search/query.svelte';
	import PickRow from './PickRow.svelte';
	import { MAX_ADD_MANY } from '$lib/contract/crates';
	import { historyOf, matchesOf, serverApi, toggled, type AddSongsApi } from './add-songs';

	let {
		crate,
		offline = false,
		api = serverApi,
		onclose,
		onadded,
		onfail
	}: {
		crate: { id: string; name: string; songIds: readonly string[] };
		offline?: boolean;
		api?: AddSongsApi;
		onclose: () => void;
		/** The songs went in: how many, and the ids, so the page shows them at once. */
		onadded?: (songIds: string[]) => void;
		/** `locked` or `not_found`: the sheet has closed, and the page says why (C-24, the gone toast). */
		onfail?: (code: 'locked' | 'not_found') => void;
	} = $props();

	const a = t.room.addSongs;
	const inCrate = $derived(new Set(crate.songIds));

	let history = $state<Song[] | null>(null);
	let historyFailed = $state(false);
	async function loadHistory(): Promise<void> {
		historyFailed = false;
		const s = await api.shelves();
		if (s) history = historyOf(s, inCrate);
		else historyFailed = true;
	}
	void loadHistory();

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
	const pending = $derived(typing ? searching : history === null && !historyFailed);

	// By id, in the order ticked: a tick survives a new query (§11).
	let ticked = $state<string[]>([]);
	let adding = $state(false);
	const toggle = (s: Song) => (ticked = toggled(ticked, s.id));

	// Closed (×, Esc or Back) while an add is on its way: its answer must not close it again, which would go Back from
	// C-13 to C-12 (#5125).
	let closed = false;
	$effect(() => () => (closed = true));
	function close(): void {
		if (closed) return;
		closed = true;
		onclose();
	}

	async function add(): Promise<void> {
		if (adding || offline || ticked.length === 0) return;
		adding = true;
		const ids = [...ticked];
		const r = await api.add(crate.id, ids);
		adding = false;
		if (!r.ok) {
			// The ticks stay for another go (AR-22); locked or gone closes the sheet for the page to explain.
			if (r.code === 'failed') return toast.fail(t.state.couldntSave);
			close();
			return onfail?.(r.code);
		}
		const token = r.undo;
		const crateId = crate.id;
		onadded?.(ids);
		close();
		toast.undo(a.added(ids.length, crate.name), {
			kind: 'local',
			run: () =>
				void api.undo(crateId, token).then((why) => {
					if (why) toast.fail(why === 'undo_expired' ? t.errors.undo_expired : t.state.couldntSave);
				})
		});
	}

	/** Esc clears a typed query first, and only then closes the sheet (§6). */
	function onkeydown(e: KeyboardEvent): void {
		if (e.key !== 'Escape' || !typing) return;
		e.stopPropagation();
		e.preventDefault();
		void search('');
	}
</script>

<ResponsiveSheet open={true} title={a.title(crate.name)} size="tall" data-screen="C-14" onclose={close}>
	<div class="body">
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
								selected={ticked.includes(s.id)}
								query={typing ? q : ''}
								ontoggle={() => toggle(s)}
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
	</div>
	{#snippet footer()}
		<div data-region="sheet-foot">
			<!-- One add-many takes 50 (D-42): at the cap a tick more is refused, so the footer says why. -->
			{#if ticked.length >= MAX_ADD_MANY}<p class="limit" role="status" data-limit>{a.limit(MAX_ADD_MANY)}</p>{/if}
			<SheetActions
				primary={{
					label: ticked.length ? a.addN(ticked.length) : a.add,
					icon: Plus,
					loading: adding,
					loadingLabel: t.song.adding,
					disabled: ticked.length === 0 || offline,
					disabledReason: ticked.length === 0 ? a.tickFirst : undefined,
					offline,
					reasonToast: true,
					onclick: () => void add(),
					'data-add': ''
				}}
			/>
		</div>
	{/snippet}
</ResponsiveSheet>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	.picks,
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	p {
		margin: 0;
	}
	.limit {
		margin-bottom: var(--enc-space-xs);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		text-align: center;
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
