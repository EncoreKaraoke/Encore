<!-- G-11's card (the prototype's `.surpr`): large art, the title in the sign face, artist · year, then up to two tags.
  A local component, since C2 has only tile and row (G-11 §4). The card's button opens G-10. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';

	let { song, onopen }: { song: SongView; onopen: () => void } = $props();
	const ICONS: Record<string, Component<{ 'aria-hidden'?: boolean | 'true' | 'false' }>> = { duet: Duet };
</script>

<div class="surpr" data-region="surprise-card" aria-live="polite">
	<button type="button" class="open" onclick={onopen}>
		<span class="pic"
			><SongArt song={song} size="tile"
				>{#if song.duet}<Duet />{/if}</SongArt
			></span
		>
		<b data-song-meta>{song.title}</b>
		<span class="ar">{t.surprise.meta(song.artist, song.year)}</span>
	</button>
	{#if song.tags.length}
		<div class="tags">
			{#each song.tags.slice(0, 2) as tag (tag.label)}<Tag
					label={tag.label}
					variant={tag.variant}
					icon={tag.icon ? ICONS[tag.icon] : undefined}
				/>{/each}
		</div>
	{/if}
</div>

<style>
	.surpr {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.open {
		appearance: none;
		display: grid;
		gap: var(--enc-space-2xs);
		padding: 0;
		border: 0;
		background: transparent;
		text-align: left;
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	/* The art at 60 % of the sheet, never past a tile (§3). */
	.pic {
		display: block;
		width: min(60%, var(--enc-size-tile));
	}
	.pic :global(.art) {
		aspect-ratio: 1;
	}
	b {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		font-stretch: condensed;
		line-height: var(--enc-font-line-height-snug);
	}
	.ar {
		color: var(--enc-color-text-secondary);
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-3xs);
	}
</style>
