<!-- G-15 Add to playlist (D-08): at `/save/[mediaId]` over the song sheet. Tick the lists the song goes in, one or
  several, or make a new one (G-14 in song mode); Done closes it. Each tick is saved at once and toasts with Undo;
  saving never puts the song in the line. Never locked: the lists are yours.
  shortcut: offline the ticks wait with their reason rather than queueing (AR-23c's queue comes with the shared
  own-edit queue); G-21 Mine's ⋯ › Save to playlist opens it once that menu item is built; tablet and wide are phase 5. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { page } from '$app/state';
	import type { ApiError, ApiOk, PlaylistItem, PlaylistItemOp, PlaylistSummary, SongDetail } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openPlaylistNameFor } from '$lib/client/shell/history.svelte';
	import PlaylistTickRow from './PlaylistTickRow.svelte';
	import { itemFor, ticked } from './save';
	import { uuid } from '$lib/uuid';

	let { id, onclose }: { id: string; onclose: () => void } = $props();
	const s = t.playlist.save;
	// The layout mounts the sheet afresh for each song, so its song never changes while it is open.
	// svelte-ignore state_referenced_locally
	const songId = id;
	// Offline, the rows point at New playlist's own reason (the Button names it), read once it's drawn, so the sentence
	// is said once (the #2674 review).
	let addBtn = $state<HTMLElement | null>(null);
	let reasonId = $state<string | undefined>();
	$effect(() => {
		const off = !online;
		void tick().then(() => (reasonId = off ? (addBtn?.getAttribute('aria-describedby') ?? undefined) : undefined));
	});

	let lists = $state<PlaylistSummary[] | null>(null);
	let failed = $state(false);
	let busy = $state<string | null>(null);
	let fetched = $state<{ title: string; artist: string } | null>(null);
	const online = $derived(party.connection === 'online');

	async function load(): Promise<void> {
		failed = false;
		try {
			const res = await fetch(`/api/me/playlists?songId=${encodeURIComponent(songId)}`);
			const body = (await res.json()) as ApiOk<PlaylistSummary[]> | ApiError;
			if (!body.ok) throw new Error(body.code);
			lists = body.data;
		} catch {
			failed = true;
		}
	}
	void load();

	// The sub line names the song: the store's copy when it has one (also once a cold load's first snapshot lands),
	// else the detail's (D-36).
	const known = $derived(party.songs.get(songId));
	const named = $derived(known ? { title: known.title, artist: known.artist } : fetched);
	if (!party.songs.get(songId))
		void fetch(`/api/songs/${encodeURIComponent(songId)}`)
			.then((r) => r.json() as Promise<ApiOk<SongDetail> | ApiError>)
			.then((b) => {
				if (b.ok) fetched = { title: b.data.song.title, artist: b.data.song.artist };
			})
			.catch(() => {});

	type Answer = { items: PlaylistItem[]; undo?: string };
	async function send(listId: string, op: PlaylistItemOp): Promise<Answer | 'duplicate' | null> {
		try {
			const res = await fetch(`/api/me/playlists/${encodeURIComponent(listId)}/items`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json', 'idempotency-key': uuid() },
				body: JSON.stringify(op)
			});
			const body = (await res.json()) as ApiOk<Answer> | ApiError;
			if (body.ok) return body.data;
			return body.code === 'duplicate' ? 'duplicate' : null;
		} catch {
			return null;
		}
	}

	/** Set list `pl` to hold the song or not, at once; the server's answer settles it, a failure puts it back. A tap
	 *  while any list's last one is on its way is ignored. */
	async function toggle(pl: PlaylistSummary): Promise<void> {
		if (!lists || busy) return;
		const before = lists;
		const adding = !pl.containsItemId;
		lists = ticked(lists, pl.id, adding ? 'pending' : null);
		busy = pl.id;
		const answer = await send(pl.id, adding ? { op: 'add', songId } : { op: 'remove', itemId: pl.containsItemId! });
		busy = null;
		// Already in it from another phone: it is ticked, no error (§11).
		if (answer === 'duplicate') return void load();
		if (!answer) {
			lists = before;
			toast.fail(t.state.couldntSave);
			return;
		}
		const itemId = itemFor(answer.items, songId);
		const undo = answer.undo;
		lists = ticked(lists!, pl.id, itemId);
		const name = pl.name;
		if (adding)
			toast.undo(
				t.playlist.toast.savedTo(name),
				{ kind: 'local', run: () => void undoTo(pl.id, itemId ? { op: 'remove', itemId } : null) },
				{ icon: Heart }
			);
		else
			toast.undo(
				t.playlist.toast.removedFrom(name),
				{ kind: 'local', run: () => void undoTo(pl.id, undo ? { op: 'undo', undo } : null) },
				{ icon: Close }
			);
	}

	/** Undo: the inverse op (the new item out, or the removed one back at its place, D-08). */
	async function undoTo(listId: string, op: PlaylistItemOp | null): Promise<void> {
		if (!op) return;
		const answer = await send(listId, op);
		if (!answer || answer === 'duplicate') return void load();
		if (lists) lists = ticked(lists, listId, itemFor(answer.items, songId));
	}

	const cold = !!page.state.cold;
</script>

<ResponsiveSheet
	open={true}
	title={s.title}
	subtitle={named ? s.sub(named.title, named.artist) : undefined}
	size="auto"
	data-ui="enc"
	data-screen="G-15"
	data-region="sheet"
	onclose={onclose}
>
	<div class="body">
		<Loading pending={lists === null && !failed} label={t.state.loading.generic} shape="rows" count={3}>
			{#if lists === null}
				<div class="error" role="alert">
					<p>{t.playlist.list.loadFailed}</p>
					<span><Button variant="secondary" size="tap" onclick={() => void load()}>{t.state.tryAgain}</Button></span>
				</div>
			{:else if lists.length}
				<div class="rows" role="group" aria-label={s.group} data-region="lists">
					{#each lists as pl (pl.id)}
						<PlaylistTickRow
							playlist={pl}
							on={!!pl.containsItemId}
							busy={busy === pl.id}
							disabled={!online}
							describedby={reasonId}
							ontoggle={() => void toggle(pl)}
						/>
					{/each}
				</div>
			{:else}
				<div class="empty" data-region="lists">
					<h3>{s.emptyTitle}</h3>
					<p>{s.emptyBody(named?.title ?? '')}</p>
				</div>
			{/if}
		</Loading>
		<!-- Offline, New playlist's own reason is the one line saying why; the rows point at it too (the #2674 review). -->
		<Button
			bind:ref={addBtn}
			variant="secondary"
			size="action"
			block
			disabled={!online}
			disabledReason={online ? undefined : t.state.conn.wait}
			onclick={() => openPlaylistNameFor(songId, cold)}><Plus aria-hidden="true" />{t.playlist.list.new}</Button
		>
		<p class="note">{s.note}</p>
	</div>
	{#snippet footer()}
		<Button variant="primary" size="action" block onclick={onclose}><Check aria-hidden="true" />{s.done}</Button>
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
	.note,
	.error p {
		margin: 0;
	}
	.empty p,
	.note,
	.error p {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.error p {
		margin-bottom: var(--enc-space-2xs);
	}
	/* app.css `p`: a reading measure, and no last word left alone. */
	.note {
		max-width: var(--enc-size-measure);
		text-wrap: pretty;
	}
</style>
