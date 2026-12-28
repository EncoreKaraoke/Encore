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
	import { songName } from '$lib/client/song/detail';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { openPlaylistNameFor } from '$lib/client/shell/history.svelte';
	import PlaylistTickRow from './PlaylistTickRow.svelte';
	import { SaveState } from './save-state.svelte';

	let { id, onclose }: { id: string; onclose: () => void } = $props();
	const s = t.playlist.save;
	// The layout mounts the sheet afresh for each song, so its song never changes while it is open.
	// svelte-ignore state_referenced_locally
	const songId = id;

	const saved = new SaveState(songId);
	const lists = $derived(saved.lists);
	let fetched = $state<{ title: string; artist: string } | null>(null);
	const online = $derived(saved.online);

	// The sub line names the song: the store's copy when it has one (also once a cold load's first snapshot lands),
	// else the detail's (D-36).
	const known = $derived(party.songs.get(songId));
	const named = $derived(known ? { title: known.title, artist: known.artist } : fetched);
	if (!party.songs.get(songId)) void songName(songId).then((n) => (fetched = n));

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
			pending={(lists === null && !saved.failed) || (lists?.length === 0 && !named)}
			label={t.state.loading.generic}
			shape="rows"
			count={3}
		>
			{#if lists === null}
				<div class="error" role="alert">
					<p>{t.playlist.list.loadFailed}</p>
					<span
						><Button variant="secondary" size="tap" onclick={() => void saved.load()}>{t.state.tryAgain}</Button></span
					>
				</div>
			{:else if lists.length}
				<div class="rows" role="group" aria-label={t.playlist.list.title} data-region="lists">
					{#each lists as pl (pl.id)}
						<PlaylistTickRow
							playlist={pl}
							on={!!pl.containsItemId}
							busy={saved.busy.includes(pl.id)}
							ontoggle={() => void saved.toggle(pl)}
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
