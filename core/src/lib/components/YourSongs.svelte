<script lang="ts">
	// Songs' Your songs chip (proposal 36), loaded on its first show like the Ready shelf. See
	// docs/FRONTEND.md#the-sing-tab.
	import { untrack, type ComponentProps } from 'svelte';
	import { resolve } from '$app/paths';
	import type { Media, QueueEntry } from '$lib/contract';
	import { room } from '$lib/stores/room';
	import SongRow from '$lib/components/SongRow.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Empty from '$lib/components/ui/empty';
	import Icon from '$lib/ui/Icon.svelte';
	import {
		cachedYourSongs,
		loadYourSongs,
		removeYourSong,
		withSaveBack,
		withoutSave,
		yourSongBadges,
		type YourSong,
		type YourSongs
	} from '$lib/your-songs';

	let {
		meId,
		name,
		entries,
		catalog,
		row,
		onfind
	}: {
		meId: string;
		name: string;
		entries: QueueEntry[];
		catalog: Map<string, Media>;
		/** The row's SongRow props, from Songs, so a row here acts exactly like a search row. */
		row: (media: Media, song: YourSong) => ComponentProps<typeof SongRow>;
		onfind: (song: YourSong) => void;
	} = $props();

	// The cache paints at once on a return; the fetch refreshes it.
	let yours = $state<YourSongs | null>(untrack(() => cachedYourSongs(meId)));
	// The last list from the server, before any removal in flight: where a refused one goes back (#1570).
	let loaded = untrack(() => yours);
	function refresh() {
		const id = meId;
		void loadYourSongs(id).then((r) => {
			// Dropped if the singer changed while it was in the air.
			if (!r || meId !== id) return;
			room.mergeMedia(r.songs.flatMap((s) => (s.media ? [s.media] : [])));
			yours = loaded = r;
		});
	}
	$effect(() => {
		void meId;
		untrack(refresh);
	});
	// One of my turns just left the queue (sung, skipped or failed), so the list has changed.
	let mineBefore = new Set<string>();
	$effect(() => {
		const mine = new Set(entries.filter((e) => e.singerId === meId).map((e) => e.id));
		const gone = [...mineBefore].some((id) => !mine.has(id));
		mineBefore = mine;
		if (gone) untrack(refresh);
	});

	// The catalog alone, so a song the room refused as deleted (`#songGone`) leaves the list, or stays as "Needs
	// making" while you saved it.
	const rows = $derived(
		(yours?.songs ?? []).flatMap((s) => {
			const media = s.mediaId ? catalog.get(s.mediaId) : undefined;
			return media || s.saved ? [{ song: s, media, key: media?.id ?? s.saved!.id }] : [];
		})
	);

	/** Remove a save: gone from the list at once, and only that song back if the server refuses. */
	async function unsave(song: YourSong) {
		if (!yours || !song.saved) return;
		const base = loaded ?? yours;
		yours = withoutSave(yours, song);
		if (!(await removeYourSong(song.saved.id))) yours = yours && withSaveBack(yours, song, base);
		else refresh();
	}
</script>

<div class="yours-head">
	{#if yours?.canKeep}
		<!-- The list is on this phone only until they keep themselves: a phone chip that goes there. -->
		<Button
			variant="secondary"
			size="tap"
			data-chip
			href={resolve('/settings/you')}
			aria-label="Keep songs: on this phone only. Keep {name} to have them on any phone"
			><Icon name="phone" /> Keep songs</Button
		>
	{/if}
</div>
<!-- Nothing until the first answer (or the cache): "Songs you sing land here" is for a list that really is empty. -->
{#if yours}{#each rows as { song, media, key } (key)}
		{#snippet badges()}
			{#each yourSongBadges(song) as b (b.label)}
				<Badge
					>{#if b.icon}<Icon name={b.icon} />{/if}<span aria-hidden="true">{b.text}</span><span class="vh"
						>{b.label}</span
					></Badge
				>
			{/each}
		{/snippet}
		<SongRow
			{...media
				? row(media, song)
				: {
						title: song.title,
						artist: song.artist ?? undefined,
						readiness: 'unacquired' as const,
						onfind: () => onfind(song)
					}}
			flat
			extra={badges}
			onunsave={song.saved ? () => unsave(song) : undefined}
		/>
	{:else}
		<Empty.Root>
			<Empty.Header>
				<Empty.Description>Songs you sing land here.</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/each}{/if}

<style>
	/* The Keep chip, at the end of the line the chips leave. */
	.yours-head {
		display: flex;
		justify-content: flex-end;
	}
</style>
