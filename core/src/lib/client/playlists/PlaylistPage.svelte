<!-- G-13 Playlist (D-08): one of your lists. Back and the name, "6 songs · only you see this list", Add all and its
  note, the songs as C6 rows (open the song, ⋯, the grip; swipe left to remove), then Rename and Delete playlist. Move
  and remove show at once and toast with Undo; offline they wait on this phone (AR-23c). An unknown or someone
  else's list is the in-page gone state. Never locked: the list is yours.
  Rename opens G-14's sheet. shortcut: Add all opens G-16 (#2017) and Delete G-17 (#2018) once those sheets exist;
  until then they do nothing. Songs refresh on show and reconnect, not on `song.upsert`. Tablet and wide are phase 5. -->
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
	import Music from '$lib/components/enc/icons/Music.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { openDrawer, openPlaylistName, openSongSheet } from '$lib/client/shell/history.svelte';
	import type { PlaylistItemOp } from '$lib/contract';
	import { rowsOf, type PlaylistRow } from './playlist';
	import { OnePlaylist } from './playlist.svelte';
	import { ownerOf } from './cache';

	let { id }: { id: string } = $props();

	const p = t.playlist;
	// svelte-ignore state_referenced_locally
	const one = new OnePlaylist(id);
	const adder = new AddSong();
	const online = $derived(party.connection === 'online');
	const pl = $derived(one.pl);
	const rows = $derived(pl ? rowsOf(pl, adder.mine) : []);
	let said = $state('');

	// Read on arrival, and again whenever this phone is someone else (or `me` arrives after the page).
	$effect(() => {
		ownerOf(party.me);
		untrack(() => void one.flush().then(() => one.load()));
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
	// After a reconnect: the edits made offline go, once each, then the list is read again.
	let wasOnline = true;
	$effect(() => {
		const now = online;
		if (now && !wasOnline) void one.flush().then((clean) => clean || toast.fail(t.state.couldntSave));
		wasOnline = now;
	});

	// Back: the entry before when it is the app's own, else My playlists in its place (§6).
	let inApp = false;
	afterNavigate((nav) => {
		if (nav.type !== 'enter' && nav.from && nav.from.url.pathname !== page.url.pathname) inApp = true;
	});
	function back() {
		if (inApp) history.back();
		else void goto(resolve('/playlists'), { replaceState: true });
	}

	const titleOf = (itemId: string) => rows.find((r) => r.item.id === itemId)?.view.song.title ?? '';

	async function send(op: PlaylistItemOp, done: (undo: string | undefined) => void) {
		const r = await one.run(op, online);
		if (r.ok === 'queued') toast.info(t.line.offlineMine);
		else if (r.ok) done(r.undo);
		else if (r.code !== 'stale') toast.fail(t.state.couldntSave);
	}
	const undoOf = (undo: string) => ({ kind: 'local' as const, run: () => void send({ op: 'undo', undo }, () => {}) });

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

	// shortcut: G-16 (#2017) and G-17 (#2018) are what these open; until then they do nothing.
	const addAll = () => {};
	const rename = () => openPlaylistName(id);
	const del = () => {};
</script>

<main data-ui="enc" data-screen="G-13" class="g13">
	<div class="top" data-region="page-header">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button>
		<h1 tabindex="-1">{one.status === 'gone' ? p.page.goneHeading : (pl?.name ?? '')}</h1>
	</div>

	<Loading pending={!pl && one.status === 'loading'} label={t.state.loading.generic} shape="rows" count={5}>
		{#if one.status === 'gone'}
			<div class="empty" data-region="songs">
				<span class="icon" aria-hidden="true"><Music /></span>
				<h3>{p.page.goneTitle}</h3>
				<p>{p.page.goneBody}</p>
				<Button variant="secondary" size="action" href={resolve('/discover')}>{p.page.goneBack}</Button>
			</div>
		{:else if !pl}
			<div class="error" role="alert">
				<p>{p.page.loadFailed}</p>
				<span><Button variant="secondary" size="tap" onclick={() => void one.load()}>{t.state.tryAgain}</Button></span>
			</div>
		{:else}
			<p class="meta">{p.page.meta(p.count(pl.count))}</p>
			{#if rows.length}
				<div class="actions" data-region="actions">
					<Button
						variant="primary"
						size="action"
						block
						disabled={!online}
						disabledReason={online ? undefined : t.state.conn.wait}
						onclick={addAll}><Queue aria-hidden="true" />{p.page.addAll}</Button
					>
					<p class="reason">{p.page.addAllNote}</p>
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
				<div class="empty" data-region="songs">
					<span class="icon" aria-hidden="true"><Music /></span>
					<h3>{p.page.emptyTitle}</h3>
					<p>{p.page.emptyBody}</p>
					<Button variant="primary" size="action" href={resolve('/search')}>{p.page.emptyCta}</Button>
				</div>
			{/if}
			<div class="twin" data-region="manage">
				<Button variant="quiet" size="tap" onclick={rename}>{p.page.rename}</Button>
				<Button
					variant="danger"
					size="tap"
					disabled={!online}
					disabledReason={online ? undefined : t.state.conn.wait}
					onclick={del}>{p.page.delete}</Button
				>
			</div>
		{/if}
	</Loading>
	<span class="vh" aria-live="polite">{said}</span>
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
	.actions {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.reason {
		margin: 0;
		text-align: center;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.songs {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.songs h3 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-secondary);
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
	.empty {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-xl) var(--enc-space-md);
		text-align: center;
	}
	.empty h3,
	.empty p,
	.error p {
		margin: 0;
	}
	.empty p,
	.error p {
		color: var(--enc-color-text-secondary);
	}
	.error p {
		margin-bottom: var(--enc-space-2xs);
	}
	.icon {
		display: grid;
		color: var(--enc-color-accent-add);
	}
	.icon :global(svg) {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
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
	:global(html[data-text='130']) h1 {
		font-size: var(--enc-font-size-phone-title);
	}
</style>
