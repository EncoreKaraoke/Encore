<!-- ENC-NGSR-005 (search.md `list-artist`): one artist's songs, pushed in Search from the Song page's Go to the artist.
  Back, the name and how many songs (and how many ready), Add a random one, then the rows, ready ones first. A row's
  Add is G-05's; its body opens the Song page, as a Search result does. shortcut: a banned song's popup is G-06's. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { api } from '$lib/party/api';
	import { t } from '$lib/copy';
	import type { ArtistSongs, Song } from '$lib/party/phone-view';
	import { party } from '$lib/party/store.svelte';
	import { songViewOf } from '$lib/party/song-view';
	import { layout } from '$lib/client/layout.svelte';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { pushTo } from '$lib/client/shell/push/push';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SongCard from '$lib/components/enc/song-card/SongCard.svelte';
	import { Button } from '$lib/components/ui/button';
	import Plus from '$lib/components/enc/icons/Plus.svelte';

	let { name }: { name: string } = $props();

	const p = t.song.artistList;
	// undefined while on the way, null when it didn't load. Fetched here, as the Song page's detail is.
	let artist = $state<ArtistSongs | null | undefined>(undefined);
	async function load(): Promise<void> {
		artist = undefined;
		const res = await api.get<ArtistSongs>(`/api/songs/artist/${encodeURIComponent(name)}`);
		artist = res.ok ? res.data : null;
	}
	$effect(() => void load());
	// A song.upsert re-renders its row: the store's copy wins while the page holds it, as a crate's.
	const songs = $derived(artist?.songs ?? []);
	$effect(() => party.hold(songs.map((s) => s.id)));
	const live = (s: Song): Song => {
		const now = party.songs.get(s.id);
		return now ? { ...s, state: now.state } : s;
	};
	const views = $derived(songs.map(live).map(songViewOf));
	const ready = $derived(views.filter((s) => s.state === 'ready'));
	const adder = new AddSong();
	const pickable = $derived(ready.filter((s) => !adder.mine.has(s.id) && !adder.added.has(s.id)));

	const open = (id: string): void => pushTo(resolve('/(client)/search/song/[mediaId]', { mediaId: id }));
	function random(): void {
		const song = pickable[Math.floor(Math.random() * pickable.length)];
		if (song) adder.add(song);
	}
</script>

<EncPushPage title={name} parent={resolve('/search')}>
	{#snippet header()}
		<div class="head">
			<h1 tabindex="-1">{name}</h1>
			{#if artist && !layout.canvas}<p>{p.count(views.length, ready.length)}</p>{/if}
		</div>
	{/snippet}
	<Loading pending={artist === undefined} label={t.state.loading.generic} shape="rows" count={3}>
		{#if artist}
			<div class="body">
				<!-- ENC-NGW-008 (AT-W-25, r6 `spot-artist`): on the canvas the count sits in the Song page's meta row, the
				  artist's first song's art beside it, and no banner. -->
				{#if layout.canvas}
					<div class="meta" data-region="artist-meta">
						<span class="art"><SongArt song={views[0] ?? null} size="tile" /></span>
						<p>{p.count(views.length, ready.length)}</p>
					</div>
				{/if}
				{#if pickable.length}
					<!-- r6 `spot-artist`: the column's width on the canvas, as the Song page's primary. -->
					<span
						><Button variant="primary" size="tap" block={layout.canvas} onclick={random}
							><Plus aria-hidden="true" />{p.random}</Button
						></span
					>
				{/if}
				<ul class="rows" data-region="artist-list">
					{#each views as song (song.id)}
						<li>
							<SongCard
								song={song}
								layout="row"
								added={adder.added.has(song.id)}
								mine={adder.mine.has(song.id)}
								onopen={open}
								onadd={() => adder.add(song)}
								onmine={() => adder.dup()}
							/>
						</li>
					{/each}
				</ul>
			</div>
		{:else}
			<div class="body" role="alert">
				<p>{t.browse.error}</p>
				<span
					><Button
						variant="secondary"
						size="tap"
						onclick={() => {
							focusPageHeading();
							void load();
						}}>{t.state.tryAgain}</Button
					></span
				>
			</div>
		{/if}
	</Loading>
</EncPushPage>

<style>
	.head {
		min-width: 0;
	}
	h1 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	.head p,
	.body > p,
	.meta p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* The Song page's `.song` row: the art 4.5rem beside the line, `md` apart. */
	.meta {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.art {
		flex: none;
		width: 4.5rem;
	}
	/* The push page's own `lg` down the column, inside the loading frame. */
	.body {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
