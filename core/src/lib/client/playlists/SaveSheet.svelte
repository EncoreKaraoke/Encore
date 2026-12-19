<!-- G-15 Add to playlist (D-08): at `/save/[mediaId]` over the song sheet. Tick the lists the song goes in, one or
  several, or make a new one (G-14 in song mode); Done closes it. Each tick is saved at once and toasts with Undo;
  saving never puts the song in the line. Never locked: the lists are yours.
  Offline a tick waits on the own-edit queue ("Saved on this phone", AR-23c); New playlist is lean P3, as a list needs
  a server id. A read while open keeps the rows' order.
  shortcut: G-21 Mine's ⋯ › Save to playlist opens it once that menu item is built; tablet and wide are phase 5. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { page } from '$app/state';
	import type { PlaylistItem, PlaylistItemOp, PlaylistSummary } from '$lib/party/phone-view';
	import { api, request } from '$lib/party/api';
	import { songName } from '$lib/client/song/detail';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openPlaylistNameFor } from '$lib/client/shell/history.svelte';
	import PlaylistTickRow from './PlaylistTickRow.svelte';
	import {
		PENDING_ITEM,
		itemFor,
		itemsPath,
		keepOrder,
		refusalOf,
		removeUndo,
		savedChanged,
		ticked,
		undoRefusalOf,
		withWaiting
	} from './save';
	import { ops } from '$lib/client/shell/session';
	import { uuid } from '$lib/uuid';

	let { id, onclose }: { id: string; onclose: () => void } = $props();
	const s = t.playlist.save;
	// The layout mounts the sheet afresh for each song, so its song never changes while it is open.
	// svelte-ignore state_referenced_locally
	const songId = id;

	let lists = $state<PlaylistSummary[] | null>(null);
	let failed = $state(false);
	/** The lists whose save is on its way: each list's own, so a tap on another list still toggles it (§11). */
	let busy = $state<string[]>([]);
	let fetched = $state<{ title: string; artist: string } | null>(null);
	const online = $derived(party.connection === 'online');

	async function load(): Promise<void> {
		failed = false;
		const res = await api.get<PlaylistSummary[]>(`/api/me/playlists?songId=${encodeURIComponent(songId)}`);
		if (res.ok)
			lists = keepOrder(
				lists,
				withWaiting(res.data, songId, (path) => ops()?.waiting(path) ?? [])
			);
		else failed = true;
	}
	void load();
	// After a reconnect the own-edit queue sends the ticks made offline; then the lists are read again.
	let wasOnline = true;
	$effect(() => {
		const now = online;
		if (now && !wasOnline) void Promise.resolve(ops()?.replay()).then(load);
		wasOnline = now;
	});

	// The sub line names the song: the store's copy when it has one (also once a cold load's first snapshot lands),
	// else the detail's (D-36).
	const known = $derived(party.songs.get(songId));
	const named = $derived(known ? { title: known.title, artist: known.artist } : fetched);
	if (!party.songs.get(songId)) void songName(songId).then((n) => (fetched = n));

	type Answer = { items: PlaylistItem[]; undo?: string };
	/** The server's answer, or the code it refused with. */
	async function send(listId: string, op: PlaylistItemOp): Promise<Answer | string> {
		const res = await request<Answer>(itemsPath(listId), {
			method: 'PUT',
			headers: { 'idempotency-key': uuid() },
			body: JSON.stringify(op)
		});
		return res.ok ? res.data : res.code;
	}

	/** Set list `pl` to hold the song or not, at once; the server's answer settles it, a failure puts that list back.
	 *  A tap on a list whose last one is on its way is ignored; the other lists still toggle (§11). */
	async function toggle(pl: PlaylistSummary): Promise<void> {
		if (!lists || busy.includes(pl.id)) return;
		const was = pl.containsItemId ?? null;
		// Ticked by a `duplicate` whose lists never came back, or waiting on this phone: its item is not known, so read
		// them (online), don't send.
		if (was === PENDING_ITEM) return void (online && load());
		const adding = !was;
		const op: PlaylistItemOp = adding ? { op: 'add', songId } : { op: 'remove', itemId: was! };
		lists = ticked(lists, pl.id, adding ? PENDING_ITEM : null);
		// Offline the tick waits on the own-edit queue, which says Saved on this phone (AR-23c); no Undo then.
		if (!online) {
			if (!(await ops()?.write('PUT', itemsPath(pl.id), op)) && lists) lists = ticked(lists, pl.id, was);
			return;
		}
		busy = [...busy, pl.id];
		const answer = await send(pl.id, op);
		busy = busy.filter((id) => id !== pl.id);
		// Already in it from another phone: it is ticked, no error (§11).
		if (answer === 'duplicate') return void load();
		if (typeof answer === 'string') {
			if (lists) lists = ticked(lists, pl.id, was);
			toast.fail(refusalOf(answer).text);
			return;
		}
		const itemId = itemFor(answer.items, songId);
		const back = removeUndo(answer.undo);
		lists = ticked(lists!, pl.id, itemId);
		const name = pl.name;
		if (adding)
			toast.undo(
				t.playlist.toast.savedTo(name),
				{ kind: 'local', run: () => void undoTo(pl.id, itemId ? { op: 'remove', itemId } : null) },
				{ icon: Heart }
			);
		else if (back)
			toast.undo(
				t.playlist.toast.removedFrom(name),
				{ kind: 'local', run: () => void undoTo(pl.id, back) },
				{ icon: Close }
			);
	}

	/** Undo: the inverse op (the new item out, or the removed one back at its place, D-08). */
	async function undoTo(listId: string, op: PlaylistItemOp | null): Promise<void> {
		// A list whose own save is still on its way can't take the Undo now: say so rather than nothing (#5297).
		if (!op || busy.includes(listId)) return void toast.fail(t.state.couldntSave);
		// The list is busy while its Undo is on the way, so a tap on it can't interleave with it (#5030).
		busy = [...busy, listId];
		const answer = await send(listId, op);
		busy = busy.filter((id) => id !== listId);
		savedChanged(songId);
		// The song already back in it (`duplicate`) is what the Undo asked for. Any other refusal says why (#5297).
		if (typeof answer === 'string') {
			if (answer !== 'duplicate') {
				const say = undoRefusalOf(answer);
				if (say.info) toast.info(say.text);
				else toast.fail(say.text);
			}
			return void load();
		}
		if (lists) lists = ticked(lists, listId, itemFor(answer.items, songId));
	}

	const cold = !!page.state.cold;
</script>

<ResponsiveSheet
	open={true}
	title={t.song.saveTo}
	subtitle={named ? s.sub(named.title, named.artist) : undefined}
	size="auto"
	data-screen="G-15"
	data-region="sheet"
	onclose={onclose}
>
	<div class="body">
		<!-- The empty block waits for the song's title, with S-04's rows until then (§5). -->
		<Loading
			pending={(lists === null && !failed) || (lists?.length === 0 && !named)}
			label={t.state.loading.generic}
			shape="rows"
			count={3}
		>
			{#if lists === null}
				<div class="error" role="alert">
					<p>{t.playlist.list.loadFailed}</p>
					<span><Button variant="secondary" size="tap" onclick={() => void load()}>{t.state.tryAgain}</Button></span>
				</div>
			{:else if lists.length}
				<div class="rows" role="group" aria-label={t.playlist.list.title} data-region="lists">
					{#each lists as pl (pl.id)}
						<PlaylistTickRow
							playlist={pl}
							on={!!pl.containsItemId}
							busy={busy.includes(pl.id)}
							ontoggle={() => void toggle(pl)}
						/>
					{/each}
				</div>
			{:else}
				<div class="empty" data-region="lists">
					<h3>{t.playlist.list.emptyTitle}</h3>
					<p>{s.emptyBody(named?.title ?? '')}</p>
				</div>
			{/if}
		</Loading>
		<!-- Offline, New playlist dims with its own reason: a list needs a server id (AR-23c). -->
		<Button variant="secondary" size="action" block offline={!online} onclick={() => openPlaylistNameFor(songId, cold)}
			><Plus aria-hidden="true" />{t.playlist.list.new}</Button
		>
	</div>
	{#snippet footer()}
		<SheetActions primary={{ label: t.room.addScreen.done, icon: Check, onclick: onclose }} />
	{/snippet}
</ResponsiveSheet>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	.empty {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-md);
		text-align: center;
	}
	.empty h3,
	.empty p,
	.error p {
		margin: 0;
	}
	.empty p,
	.error p {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.error p {
		margin-bottom: var(--enc-space-2xs);
	}
</style>
