<!-- G-13 Playlist, next-gen (ENC-NGYOU-002; list-playlist, NG-058 to NG-060): Back and the header ⋯, the list's mosaic,
  its name and "6 songs · 5 ready", then flat song rows: a tap opens the song, a swipe right adds it, ⋯ is the song
  menu with Remove from playlist. A song that left the library is dim with only Remove. The header ⋯ is a popover
  (Rename, Edit order, Delete playlist); on wide it pushes Playlist options, and the name is the head's title. Edit
  order (`?edit`) shows grips and Done (on wide, Back under the title Edit order), no ⋯ or swipe. Delete confirms in the alert, then an Undo toast (AT-YOU-05). Moves and removes show at once; offline
  they wait on this phone (AR-23c). An unknown or someone else's list is the in-page gone state. -->
<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { SONG_ROW_WORDS } from '$lib/copy/kit';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SongRow from '$lib/components/enc/song-row/SongRow.svelte';
	import EncPopover from '$lib/components/enc/popover/EncPopover.svelte';
	import type { RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { inCanvas } from '$lib/components/enc/canvas';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import More from '$lib/components/enc/icons/More.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Grip from '$lib/components/enc/icons/Grip.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import {
		openDuetSheet,
		openPlaylistName,
		openReportHere,
		openSaveSheet,
		openSongSheet
	} from '$lib/client/shell/history.svelte';
	import { pushPage } from '$lib/client/shell/push-move';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import type { PlaylistItemOp } from '$lib/party/phone-view';
	import { rowsOf, type PlaylistRow } from './playlist';
	import { OnePlaylist } from './playlist.svelte';
	import { ownerOf } from './cache';
	import { deletePlaylist } from './delete';
	import PlaylistMosaic from './PlaylistMosaic.svelte';
	import PlaylistEditRow from './PlaylistEditRow.svelte';
	import { focusOnArrival } from '$lib/client/shell/focus';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { ops } from '$lib/client/shell/session';

	let { id }: { id: string } = $props();

	const p = t.playlist;
	const canvas = inCanvas();
	// svelte-ignore state_referenced_locally
	const one = new OnePlaylist(id, fetch, ops);
	const adder = new AddSong();
	const online = $derived(party.connection === 'online');
	const pl = $derived(one.pl);
	const rows = $derived(pl ? rowsOf(pl, adder.mine) : []);
	const ready = $derived(rows.filter((r) => !r.gone && r.item.state === 'ready').length);
	const editing = $derived(page.url.searchParams.has('edit'));
	let said = $state('');

	// Read on arrival, and again whenever this phone is someone else (or `me` arrives after the page).
	$effect(() => {
		ownerOf(party.me);
		untrack(() => void one.load());
	});
	onMount(() => {
		// No push channel for your own lists (AR-42): read again when the page shows again.
		const onVisible = () => document.visibilityState === 'visible' && void one.load();
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});
	// G-14's Rename closing: read the list again for its new name (or its gone state, if deleted elsewhere).
	let naming = false;
	$effect(() => {
		const now = page.state.sheet === 'playlist-name';
		if (naming && !now) void one.load();
		naming = now;
	});
	// After a reconnect: the own-edit queue sends the edits made offline (#5292), then the list is read again.
	let wasOnline = true;
	$effect(() => {
		const now = online;
		if (now && !wasOnline) void Promise.resolve(ops()?.replay()).then(() => one.load());
		wasOnline = now;
	});

	// Back: the entry before when it is the app's own, else Playlists in its place (§6).
	afterNavigate((nav) => void focusOnArrival(nav));
	function back() {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/playlists'), { replaceState: true });
	}

	const titleOf = (itemId: string) => rows.find((r) => r.item.id === itemId)?.view.song.title ?? '';

	async function send(op: PlaylistItemOp, done: (undo: string | undefined) => void) {
		const r = await one.run(op, online);
		// Queued: the own-edit queue says Saved on this phone. A stale or gone list reads again with no word (§7).
		if (r.ok === 'queued') return;
		else if (r.ok) done(r.undo);
		else if (r.code !== 'stale' && r.code !== 'not_found') toast.fail(t.state.couldntSave);
	}
	// The Undo is never queued (#5026): its toast holds it while offline, then it is sent, or says it is too late.
	async function sendUndo(undo: string): Promise<void> {
		const r = await one.undo(undo);
		if (r === 'tooLate') toast.info(t.toast.tooLate(t.toast.why.ranOut));
		else if (r === 'failed') toast.fail(t.state.couldntSave);
	}
	const undoOf = (undo: string) => ({ kind: 'local' as const, run: () => void sendUndo(undo) });

	// Edit order: each drop saves at once, said in the live region; Done only leaves the mode (AT-YOU-04).
	function move(itemId: string, toIndex: number) {
		const title = titleOf(itemId);
		void send({ op: 'move', itemId, toIndex }, () => (said = p.announce.moved(title, toIndex + 1)));
	}

	async function remove(itemId: string) {
		const at = rows.findIndex((r) => r.item.id === itemId);
		const next = rows[at + 1] ?? rows[at - 1];
		const title = titleOf(itemId);
		const name = pl?.name ?? '';
		void send({ op: 'remove', itemId }, (undo) => {
			if (undo) toast.undo(p.toast.removed(title, name), undoOf(undo));
		});
		// Focus goes to the next row's song, else the one before, else the header ⋯ (§6).
		await tick();
		const to = next && document.querySelector<HTMLElement>(`[data-item="${CSS.escape(next.item.id)}"] .open`);
		(to ?? document.querySelector<HTMLElement>('[data-region="page-header"] [data-more]'))?.focus();
	}

	// One menu at a time: a song row's, or the header's.
	let menu = $state<{ row: PlaylistRow | null; opener: HTMLElement } | null>(null);
	function songItems(row: PlaylistRow): RowMenuItem[] {
		const song = row.view.song;
		const s = t.search.menu;
		const r = t.search.row;
		// NG-060: as Search's menu, a song that can't be made has no Add; one already in the line says so.
		const add: RowMenuItem[] =
			row.item.state === 'cant'
				? []
				: [
						{
							label: row.inSongs ? r.inLine : r.add,
							icon: Plus,
							disabled: row.inSongs,
							onselect: () => adder.add(song, id)
						}
					];
		return [
			...add,
			{ label: t.turn.yours.save, icon: Heart, onselect: () => openSaveSheet(song.id) },
			{ label: t.duet.who.label, icon: Duet, onselect: () => openDuetSheet(song.id, true) },
			// A song with no artist on record has nowhere to go.
			...(song.artist
				? [
						{
							label: s.artist(song.artist),
							icon: User,
							onselect: () => void goto(`${resolve('/search')}?q=${encodeURIComponent(song.artist)}`)
						}
					]
				: []),
			{ label: t.song.page.report, icon: Alert, onselect: () => openReportHere(song.id), apart: true },
			{ label: p.row.removeFromList, icon: Close, onselect: () => void remove(row.item.id), danger: true }
		];
	}
	// Offline, Delete waits with its reason, as the old page's button did (Lean P3, #4958).
	const headItems = (): RowMenuItem[] => [
		{ label: p.page.rename, icon: Settings, onselect: () => openPlaylistName(id) },
		{ label: p.page.editOrder, icon: Grip, onselect: () => void setEditing(true) },
		{
			label: p.page.delete,
			icon: Close,
			onselect: () => (deleting = true),
			danger: true,
			apart: true,
			disabled: !online,
			reason: t.state.conn.chip
		}
	];
	function headMore(opener: HTMLElement) {
		// Wide (wide.md §4 Centre pages): the popover is the Playlist options page.
		if (canvas) void pushPage(resolve('/(client)/playlists/[id]/options', { id }));
		else menu = { row: null, opener };
	}

	async function setEditing(on: boolean) {
		const url = new URL(page.url);
		if (on) url.searchParams.set('edit', '');
		else url.searchParams.delete('edit');
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page's own URL
		await goto(url, { replaceState: true, noScroll: true, keepFocus: true });
		await tick();
		// Done is the first focus (you.md §6); leaving, the header ⋯ takes it.
		document.querySelector<HTMLElement>(`[data-region="page-header"] ${on ? '[data-done]' : '[data-more]'}`)?.focus();
	}

	// G-17 Delete playlist: the alert, then Playlists in its place with an Undo toast (AT-YOU-05).
	let deleting = $state(false);
	// G-17's parity pair (`?state=confirm-delpl`): the confirm open on load, over the list.
	pressOnLoad('confirm-delpl', '[data-delete-playlist]', () => pl);
</script>

{#snippet heading()}
	<h1 tabindex="-1">{one.status === 'gone' ? p.page.goneHeading : (pl?.name ?? '')}</h1>
{/snippet}

<main data-screen="G-13" class="g13" class:cv={canvas} class:ed={editing}>
	<div class="top" data-region="page-header">
		{#if editing && canvas}
			<!-- Wide (spot-playlist-edit): Edit order is a page of its own; its Back leaves the mode, as Done does. -->
			<Button variant="secondary" size="icon" aria-label={t.nav.back} data-done onclick={() => void setEditing(false)}
				><Back aria-hidden="true" /></Button
			>
			<h1 tabindex="-1">{p.page.editOrder}</h1>
		{:else if editing}
			<span></span>
			<Button variant="secondary" size="tap" data-done onclick={() => void setEditing(false)}>{p.page.done}</Button>
		{:else}
			<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button
			>
			{#if canvas}{@render heading()}{/if}
			{#if pl}
				<Button
					variant="secondary"
					size="icon"
					aria-label={p.page.menu}
					aria-haspopup={canvas ? undefined : 'menu'}
					aria-expanded={canvas ? undefined : menu?.row === null}
					data-more
					onclick={(e: MouseEvent) => headMore(e.currentTarget as HTMLElement)}><More aria-hidden="true" /></Button
				>
				<!-- The parity pair's hook: the delete confirm opened on load. -->
				<button
					type="button"
					class="vh"
					tabindex="-1"
					aria-hidden="true"
					data-delete-playlist
					onclick={() => (deleting = true)}
				></button>
			{/if}
		{/if}
	</div>

	<!-- The heading is there from the first frame, so arrival focuses it (#4238). -->
	<div class="head">
		{#if pl && one.status !== 'gone'}
			<PlaylistMosaic songs={rows.filter((r) => !r.gone).map((r) => r.view.song)} />
		{/if}
		{#if !canvas}{@render heading()}{:else if editing}<h2 class="name">{pl?.name ?? ''}</h2>{/if}
		{#if pl && one.status !== 'gone'}<p class="meta">{p.page.ready(pl.count, ready)}</p>{/if}
	</div>

	<Loading pending={!pl && one.status === 'loading'} label={t.state.loading.generic} shape="rows" count={5}>
		{#if one.status === 'gone'}
			<div class="plate" data-region="songs">
				<h2>{p.page.goneTitle}</h2>
				<Button variant="secondary" size="action" block href={resolve('/')}>{t.browse.back}</Button>
			</div>
		{:else if !pl}
			<div class="error" role="alert">
				<p>{p.page.loadFailed}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void one.load()}>{t.state.tryAgain}</Button></span>
			</div>
		{:else}
			{#if rows.length}
				<ul class="rows" data-region="songs">
					{#each rows as row, i (row.item.id)}
						{@const song = row.view.song}
						<li data-item={row.item.id}>
							{#if row.gone}
								<div class="gone">
									<span class="tx"><span>{song.title}</span><span class="sub">{p.row.gone}</span></span>
									<button type="button" class="link" onclick={() => void remove(row.item.id)}>{p.row.removeGone}</button
									>
								</div>
							{:else if editing}
								<PlaylistEditRow
									row={row}
									index={i}
									count={rows.length}
									badge={row.inSongs ? SONG_ROW_WORDS.inLine : null}
									onmove={move}
									onsay={(s) => (said = s)}
								/>
							{:else}
								<!-- A song the box can't make says so on its second line, where a 320 row has room (#5804), and
								  takes no add. -->
								{@const cant = row.item.state === 'cant'}
								<SongRow
									song={song}
									sub={cant ? [song.artist, t.song.tag.cant].filter(Boolean).join(' · ') : song.artist}
									words={cant ? { ...SONG_ROW_WORDS, banned: '' } : SONG_ROW_WORDS}
									status={cant ? 'banned' : row.inSongs ? 'inline' : 'ready'}
									offline={!online}
									peek={i === 0}
									onopen={() => openSongSheet(row.item.songId)}
									onadd={() => adder.add(song, id)}
									onmore={(opener) => (menu = { row, opener })}
									menuOpen={menu?.row?.item.id === row.item.id}
								/>
							{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<!-- §5 empty: the plate, its button the plate's width. -->
				{@const [lead, end] = t.playlist.list.emptyBody.split(t.song.saveTo)}
				<div class="plate" data-region="songs">
					<h2>{p.page.emptyTitle}</h2>
					<p>{lead}<span class="unit"><b>{t.song.saveTo}</b>{end}</span></p>
					<Button variant="primary" size="action" block href={resolve('/search')}
						><Search aria-hidden="true" />{t.line.findSong}</Button
					>
				</div>
			{/if}
		{/if}
	</Loading>
	<span class="vh" aria-live="polite">{said}</span>
	{#if menu}
		{@const m = menu}
		<EncPopover
			label={m.row ? t.search.row.menu : p.page.menu}
			items={m.row ? songItems(m.row) : headItems()}
			opener={m.opener}
			onclose={() => (menu = null)}
		/>
	{/if}
	{#if pl}
		<Confirm
			bind:open={deleting}
			alert
			title={pl.name ? p.delete.title(pl.name) : p.delete.titleGeneric}
			body={p.delete.body(pl.count)}
			confirmLabel={p.delete.yes}
			icon={Close}
			offline={!online}
			onconfirm={() => deletePlaylist(id, pl.name)}
			oncancel={() => (deleting = false)}
		/>
	{/if}
</main>

<style>
	.g13 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-base);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.head {
		display: grid;
		justify-items: start;
		gap: var(--enc-space-2xs);
	}
	h1 {
		margin: var(--enc-space-sm) 0 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
		overflow-wrap: anywhere;
		outline: none;
	}
	.meta {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* Flat rows edge to edge (NG-039 §1): the page's padding is the rows' own. */
	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		margin: 0 calc(-1 * var(--enc-space-base));
		padding: 0;
		list-style: none;
	}
	.gone {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		color: var(--enc-color-text-dim);
	}
	.gone .tx {
		display: grid;
		flex: 1 1 0;
		min-width: 0;
	}
	.gone .sub {
		font-size: var(--enc-font-size-phone-small);
	}
	.link {
		appearance: none;
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--enc-color-text-secondary);
		font: inherit;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	/* The gone and empty states, the prototype's `.empty` plate. One column no wider than the plate (#5220). */
	.plate {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* The control's name and its full stop are one unit (#5220). */
	.plate p .unit {
		display: inline-block;
		max-width: 100%;
	}
	.plate h2 {
		font-size: var(--enc-font-size-phone-title);
		letter-spacing: normal;
	}
	.plate h2,
	.plate p,
	.error p {
		margin: 0;
	}
	.plate p,
	.error p {
		color: var(--enc-color-text-secondary);
	}
	.error p {
		margin-bottom: var(--enc-space-2xs);
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		border: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	@media (width <= 22.5em) {
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	/* A tablet centres the page two phones wide. */
	@media (width >= 37.5em) {
		.g13 {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 2) / 2);
		}
	}
	/* The canvas (spot-playlist, spot-playlist-edit): the name is the head's title between Back and ⋯, at a pushed
	   page's size (Edit order's title is its own, the name under the mosaic); the mosaic is small, and a hairline
	   parts the rows across the column's text width. */
	.cv .top h1 {
		flex: 1 1 0;
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
	}
	.cv .head {
		gap: var(--enc-space-xs);
	}
	.cv .head :global(.mos) {
		width: var(--enc-size-row);
	}
	.name {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
		letter-spacing: normal;
		overflow-wrap: anywhere;
	}
	/* Edit order's rows bring their own line; here the inset one stands for it. */
	.cv.ed .rows :global(.row) {
		border-top: 0;
	}
	.cv .rows li + li::before {
		content: '';
		display: block;
		margin-inline: var(--enc-space-base);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.cv .gone {
		border-top: 0;
	}
	/* Wide (spot-playlist): in the centre column from its left edge, the rows' text under the name. */
	@media (width >= 64em) {
		.g13 {
			--lead: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			padding-left: var(--lead);
			padding-right: max(var(--enc-space-xl), 100% - var(--lead) - var(--enc-size-content));
		}
	}
</style>
