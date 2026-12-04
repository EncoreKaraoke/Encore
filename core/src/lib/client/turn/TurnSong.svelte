<!-- G-24 §3.1 row 4, §3.3 row 3: the turn's song card. The art, the title (wraps, never truncates) and the artist, with
  " · with Priya" in a duet. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PersonView, SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';

	/** `over`: a line above the title (the after-song's "Your next song · you're 3rd", §3.4). */
	let { song, mate = null, over }: { song: SongView; mate?: PersonView | null; over?: string } = $props();
</script>

<div class="song" data-region="turn-song">
	<SongArt song={song} />
	<div class="words">
		{#if over}<p class="artist">{over}</p>{/if}
		<p class="title">{song.title}</p>
		<p class="artist">
			{song.artist}{#if mate}{t.turn.up.withMate(mate.firstName)}{/if}
		</p>
	</div>
</div>

<style>
	.song {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	.words {
		min-width: 0;
	}
	.title {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
	}
	.artist {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
