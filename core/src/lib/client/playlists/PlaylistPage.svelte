<!-- G-13 Playlist (D-08): one of your lists. Back and the name, "6 songs" with an (i) that says only you see the list
  (P1), Add all, the songs as C6 rows (open the song, ⋯, the grip; swipe left to remove), then Rename and Delete playlist. Move
  and remove show at once and toast with Undo; offline they wait on this phone (AR-23c). An unknown or someone
  else's list is the in-page gone state. Never locked: the list is yours.
  Rename opens G-14's sheet, Add all G-16's and Delete G-17's confirm. Songs refresh on show and reconnect, not on
  `song.upsert`. shortcut: tablet and wide are phase 5. -->
<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import LineRow from '$lib/components/enc/line-row/LineRow.svelte';
	import type { RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { openAddAll, openDrawer, openPlaylistName, openSongSheet } from '$lib/client/shell/history.svelte';
	import { pressOnLoad } from '$lib/client/shell/press-on-load.svelte';
	import type { PlaylistItemOp } from '$lib/contract';
	import { api } from '$lib/party/api';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import InfoPop from '$lib/components/enc/disclosure/InfoPop.svelte';
	import { rowsOf, type PlaylistRow } from './playlist';
	import { OnePlaylist } from './playlist.svelte';
	import { playlists } from './playlists.svelte';
	import { ownerOf } from './cache';
	import { focusOnArrival } from '$lib/client/shell/focus';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { ops } from '$lib/client/shell/session';

	let { id }: { id: string } = $props();

	const p = t.playlist;
	// svelte-ignore state_referenced_locally
	const one = new OnePlaylist(id, fetch, ops);
	const adder = new AddSong();
	const online = $derived(party.connection === 'online');
	const pl = $derived(one.pl);
	const rows = $derived(pl ? rowsOf(pl, adder.mine) : []);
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
	// After a reconnect: the own-edit queue sends the edits made offline (and says Couldn't save for a refused one,
	// #5292), then the list is read again; what still waits shows over it.
	let wasOnline = true;
	$effect(() => {
		const now = online;
		if (now && !wasOnline) void Promise.resolve(ops()?.replay()).then(() => one.load());
		wasOnline = now;
	});

	// Back: the entry before when it is the app's own, else My playlists in its place (§6).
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

	function move(itemId: string, toIndex: number, via: 'menu' | 'grip') {
		const title = titleOf(itemId);
		void send({ op: 'move', itemId, toIndex }, (undo) => {
			if (via === 'menu') said = p.announce.moved(title, toIndex + 1);
			else if (undo) toast.undo(p.toast.moved(title), undoOf(undo));
		});
	}

	async function remove(itemId: string) {
		const at = rows.findIndex((r) => r.item.id === itemId);
		const next = rows[at + 1] ?? rows[at - 1];
		const title = titleOf(itemId);
		const name = pl?.name ?? '';
		void send({ op: 'remove', itemId }, (undo) => {
			if (undo) toast.undo(p.toast.removed(title, name), undoOf(undo));
		});
		// Focus goes to the next row's open button, else the one before, else Add all (§6).
		await tick();
		const to = next && document.querySelector<HTMLElement>(`[data-item="${CSS.escape(next.item.id)}"] [data-open]`);
		(to ?? document.querySelector<HTMLElement>('[data-region="actions"] button'))?.focus();
	}

	function lead(row: PlaylistRow): RowMenuItem[] {
		if (row.item.state === 'cant') return [{ label: p.row.cantAdd, icon: Lock, disabled: true, onselect: () => {} }];
		if (row.inSongs)
			return [
				{
					label: p.row.inSongsMenu,
					icon: Check,
					onselect: () =>
						toast.action(p.toast.alreadyIn, { label: p.toast.seeLine, onaction: () => openDrawer('line') })
				}
			];
		return [{ label: p.row.add, icon: Plus, onselect: () => adder.add(row.view.song) }];
	}

	const addAll = () => openAddAll(id);
	const rename = () => openPlaylistName(id);

	// G-17 Delete playlist (D-08): a confirm with no history entry (AR-34). Deleted, the list goes for good from this
	// entry: My playlists takes its place, so Back never reopens it, and the toast's Undo brings it back there.
	let deleting = $state(false);
	const del = () => (deleting = true);
	// G-17's parity pair (`?state=confirm-delpl`): the confirm open on load, over the list.
	pressOnLoad('confirm-delpl', '[data-delete-playlist]', () => pl);
	async function deletePlaylist(): Promise<void> {
		const name = pl?.name ?? '';
		const body = await api.delete<{ undo: string }>(`/api/me/playlists/${encodeURIComponent(id)}`);
		// Deleted on another phone first: it's gone all the same, so it leaves the phone's list too, then My playlists
		// with no toast (§11, #5029).
		if (!body.ok && body.code === 'not_found') {
			playlists.drop(id);
			return void (await toMyPlaylists());
		}
		// The confirm stays open and says Couldn't save.
		if (!body.ok) throw { code: body.code };
		const undo = body.data.undo;
		// Read now: once My playlists takes the page's place, `id` is whatever the prop last read (#2828).
		const listId = id;
		playlists.drop(listId);
		await toMyPlaylists();
		toast.undo(
			t.playlist.toast.deleted(name),
			{ kind: 'local', run: () => void restore(listId, undo) },
			{ icon: Close }
		);
	}
	async function toMyPlaylists(): Promise<void> {
		await goto(resolve('/playlists'), { replaceState: true });
		await tick();
		document.querySelector<HTMLElement>('[data-screen="G-12"] h1')?.focus();
	}
	/** Undo: the list back at its old place in My playlists (D-08's restore, within the toast's 5 s). */
	async function restore(listId: string, undo: string): Promise<void> {
		const res = await api.post(`/api/me/playlists/${encodeURIComponent(listId)}/restore`, { undo });
		if (!res.ok) toast.fail(t.state.couldntSave);
		await playlists.load();
	}
</script>

<main data-screen="G-13" class="g13">
	<div class="top" data-region="page-header">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button>
		<h1 tabindex="-1" class:gone={one.status === 'gone'}>
			{one.status === 'gone' ? p.page.goneHeading : (pl?.name ?? '')}
		</h1>
	</div>

	<Loading pending={!pl && one.status === 'loading'} label={t.state.loading.generic} shape="rows" count={5}>
		{#if one.status === 'gone'}
			<div class="plate" data-region="songs">
				<h3>{p.page.goneTitle}</h3>
				<Button variant="secondary" size="action" block href={resolve('/')}>{p.page.goneBack}</Button>
			</div>
		{:else if !pl}
			<div class="error" role="alert">
				<p>{p.page.loadFailed}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void one.load()}>{t.state.tryAgain}</Button></span>
			</div>
		{:else}
			<div class="meta">
				<InfoPop label={p.count(pl.count)} about={p.page.whoSeesName} text={p.page.whoSees} />
			</div>
			{#if rows.length}
				<div class="actions" data-region="actions">
					<Button variant="primary" size="action" block offline={!online} onclick={addAll}
						><Queue aria-hidden="true" />{p.page.addAll}</Button
					>
				</div>
				<section class="songs" data-region="songs" aria-labelledby="g13-songs">
					<h3 id="g13-songs">{p.page.songs}</h3>
					<ul class="qlist">
						{#each rows as row, i (row.item.id)}
							<li data-item={row.item.id}>
								<LineRow
									turn={row.view}
									context="playlist"
									can={{ reorder: 'yes', remove: 'yes', playNext: 'none', removePerson: 'none' }}
									index={i}
									count={rows.length}
									listName={pl.name}
									gone={row.gone}
									lead={lead(row)}
									onopen={row.gone ? undefined : () => openSongSheet(row.item.songId)}
									onmove={move}
									onremove={(itemId) => void remove(itemId)}
								/>
							</li>
						{/each}
					</ul>
				</section>
			{:else}
				<!-- §5 empty: the same `.empty` plate as gone (app.js:447), its button the plate's width. -->
				{@const [lead, end] = p.page.emptyBody.split(p.page.emptyBodyBold)}
				<div class="plate" data-region="songs">
					<h3>{p.page.emptyTitle}</h3>
					<p>{lead}<span class="unit"><b>{p.page.emptyBodyBold}</b>{end}</span></p>
					<Button variant="primary" size="action" block href={resolve('/search')}
						><Search aria-hidden="true" />{p.page.emptyCta}</Button
					>
				</div>
			{/if}
			<div class="twin" data-region="manage">
				<Button variant="quiet" size="mini" onclick={rename}><Settings aria-hidden="true" />{p.page.rename}</Button>
				<Button variant="danger" size="mini" class="bg-transparent" offline={!online} data-delete-playlist onclick={del}
					><Close aria-hidden="true" />{p.page.delete}</Button
				>
			</div>
		{/if}
	</Loading>
	<span class="vh" aria-live="polite">{said}</span>
	{#if pl}
		<Confirm
			bind:open={deleting}
			title={pl.name ? p.delete.title(pl.name) : p.delete.titleGeneric}
			body={p.delete.body}
			confirmLabel={p.delete.yes}
			icon={Close}
			offline={!online}
			onconfirm={deletePlaylist}
			oncancel={() => (deleting = false)}
		/>
	{/if}
</main>

<style>
	.g13 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	/* Only the gone heading reads the row's width (`25cqi` below). */
	.top:has(> h1.gone) {
		container-type: inline-size;
	}
	h1 {
		margin: 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
		overflow-wrap: anywhere;
		outline: none;
	}
	/* Pulled up under the name (§3). */
	.meta {
		margin: calc(-1 * var(--enc-space-md)) 0 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The count and its (i) are a chip row in the prototype (R5-23): the row's gap before the (i)'s own margin. */
	.meta :global(.dp-lab) {
		gap: var(--enc-space-xs);
	}
	.actions {
		display: grid;
		gap: var(--enc-space-xs);
	}
	/* The prototype's `.grp` with its `.lbl h3`: a title-size section heading, the rows a small step under it. */
	.songs {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.songs h3 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
	}
	.qlist {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.twin {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	/* app.css `.twin > .btn`: the two share the row, and wrap whole (never a label) when it's too narrow (#4138). */
	.twin > :global(*) {
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.05);
		white-space: nowrap;
	}
	/* The gone and empty states, the prototype's `.empty` plate: sunken, left-aligned, its button the plate's width. */
	/* One column no wider than the plate: an auto column grew to its content's min-content at 200 % (#5220). */
	.plate {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* The control's name and its full stop are one unit: "Save / to playlist" split at 390. A box rather than nowrap,
	   so a name wider than the line (320 at 200 %) wraps between its words instead of running out of the plate (#5220). */
	.plate p .unit {
		display: inline-block;
		max-width: 100%;
	}
	.plate h3 {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
	}
	/* app.css `p`: a measure wide, wrapped evenly. */
	.plate p {
		max-width: var(--enc-size-measure);
		text-wrap: pretty;
		color: var(--enc-color-text-secondary);
	}
	/* A gone list's heading is the plain "Playlist", a page heading's size down (the prototype's h2). */
	/* One word beside Back: it steps down to fit the row rather than break ("Playlis / t" at 320 × 200 %). */
	/* `25cqi` is sized for the English "Playlist": a longer word would need a smaller share. */
	h1.gone {
		font-size: min(var(--enc-font-size-phone-heading), 25cqi);
	}
	.plate h3,
	.plate p,
	.error p {
		margin: 0;
	}
	.error p {
		color: var(--enc-color-text-secondary);
		margin-bottom: var(--enc-space-2xs);
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	@media (width <= 22.5em) {
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	/* Below wide only: the prototype's wide title (`.scr>.bd>.top>h2.big`) outranks its 130 % one. */
	@media (width < 64em) {
		:global(html[data-text='130']) h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	/* A tablet centres the page two phones wide (app.css `.scr>.bd` over 37.5em). */
	@media (width > 37.5em) {
		.g13 {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 2) / 2);
		}
	}
	/* Wide (R2-07 to R2-09): the title a step up, the page in the content column from its left edge,
	   Add all and Rename at their natural widths, the note left, and Delete a quiet underlined link. */
	@media (width >= 64em) {
		.g13 {
			--lead: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			padding-left: var(--lead);
			padding-right: max(var(--enc-space-xl), 100% - var(--lead) - var(--enc-size-content));
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
		.actions {
			justify-items: start;
		}
		.actions > :global(button) {
			width: auto;
			max-width: var(--enc-size-phone);
		}
		.twin {
			justify-content: flex-start;
		}
		.twin > :global(*) {
			flex: 0 0 auto;
		}
		.twin > :global(:last-child) {
			border: 0;
			text-decoration: underline;
			text-underline-offset: 0.2em;
		}
	}
</style>
