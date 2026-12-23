<!-- #6090 (NGW-006/010): the canvas's Yours row under the search row (r6 spot-rest `.yours`), Playlists' door where the
  phone has its tab. Sung before and Your nights join it with their pages (ENC-NGYOU-003). The mosaic, four songs from
  your playlists (blank art where there are fewer), is decoration. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';

	interface Props {
		/** How many playlists you have, once known. */
		playlists: number | null;
		songs: readonly SongView[];
	}
	let { playlists, songs }: Props = $props();
	const tiles = $derived([0, 1, 2, 3].map((i) => songs[i] ?? null));
</script>

<section class="yours" aria-label={t.wide.yours} data-region="yours">
	<a class="ydoor" href={resolve('/playlists')}>
		<span class="mos" aria-hidden="true">
			{#each tiles as song, i (i)}<SongArt song={song} size="tile" lit={!!song} />{/each}
		</span>
		<span class="t1">{t.nav.playlists}</span>
		{#if playlists !== null}<span class="n">{playlists}</span>{/if}
	</a>
</section>

<style>
	.yours {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--enc-space-md);
	}
	.ydoor {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-2xs) var(--enc-space-sm) var(--enc-space-2xs) 0;
		border-radius: var(--enc-radius-md);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	.mos {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1px;
		flex: none;
		width: 3rem;
		height: 3rem;
		border-radius: var(--enc-radius-sm);
		overflow: hidden;
	}
	.mos :global(.art) {
		border-radius: 0;
	}
	.t1 {
		min-width: 0;
		font-size: var(--enc-font-size-phone-small);
	}
	.n {
		color: var(--enc-color-text-dim);
		font-variant-numeric: tabular-nums;
	}
	@media (hover: hover) {
		.ydoor:hover .t1 {
			color: var(--enc-color-accent-add);
		}
	}
	@media (width < 64em) {
		.yours {
			gap: var(--enc-space-sm);
		}
		.mos {
			width: 2.5rem;
			height: 2.5rem;
		}
		.n {
			display: none;
		}
	}
	@media (46em <= width < 51em) {
		.ydoor {
			gap: var(--enc-space-xs);
		}
		.mos {
			width: 2rem;
			height: 2rem;
		}
	}
</style>
