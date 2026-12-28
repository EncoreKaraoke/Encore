<!-- ENC-NGYOU-002 (list-playlist, NG-058): the playlist's own four-record mosaic, the first four songs' art (blank art
  where there are fewer). Decoration. -->
<script lang="ts">
	import type { SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';

	let { songs }: { songs: readonly Pick<SongView, 'id' | 'signColour'>[] } = $props();
	const tiles = $derived([0, 1, 2, 3].map((i) => songs[i] ?? null));
</script>

<span class="mos" aria-hidden="true" data-region="mosaic">
	{#each tiles as song, i (i)}<SongArt song={song} size="tile" lit={!!song} />{/each}
</span>

<style>
	.mos {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1px;
		width: var(--enc-size-tile-rail);
		aspect-ratio: 1;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		overflow: hidden;
	}
	.mos :global(.art) {
		width: 100%;
		height: 100%;
		border-radius: 0;
	}
</style>
