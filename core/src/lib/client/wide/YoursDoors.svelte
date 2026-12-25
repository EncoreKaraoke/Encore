<!-- #6090 (NGW-006/010): the canvas's Yours row under the search row (r6 spot-rest `.yours`): Playlists, Sung before and
  Your nights (ENC-NGYOU-003), each with its count. Playlists' mosaic, four songs from your playlists (blank art where
  there are fewer), is decoration. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import type { MeStats } from '$lib/party/phone-view';
	import { request } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';

	interface Props {
		/** How many playlists you have, once known. */
		playlists: number | null;
		songs: readonly SongView[];
	}
	let { playlists, songs }: Props = $props();
	const tiles = $derived([0, 1, 2, 3].map((i) => songs[i] ?? null));

	// NEW-06: the two counts in one read; no number until it answers, and none on a failure.
	let stats = $state<MeStats | null>(null);
	// Only the signed-in singer is tracked: the read itself stays untracked, as SungBefore's and YourNights' do.
	const load = () => request<MeStats>('/api/me/stats').then((r) => (stats = r.ok ? r.data : null));
	$effect(() => {
		if (party.me?.singerId) untrack(() => void load());
	});
</script>

<section class="yours" aria-label={t.wide.yours} data-region="yours">
	<a class="ydoor" href={resolve('/playlists')}>
		<span class="mos" aria-hidden="true">
			{#each tiles as song, i (i)}<SongArt song={song} size="tile" lit={!!song} />{/each}
		</span>
		<span class="t1">{t.nav.playlists}</span>
		{#if playlists !== null}<span class="n">{playlists}</span>{/if}
	</a>
	<a class="ydoor" href={resolve('/you/sung')}>
		<span class="mos ic" aria-hidden="true"><Mic /></span>
		<span class="t1">{t.search.sungBefore}</span>
		{#if stats}<span class="n">{stats.songs}</span>{/if}
	</a>
	<a class="ydoor" href={resolve('/you/nights')}>
		<span class="mos ic" aria-hidden="true"><Moon /></span>
		<span class="t1">{t.you.nights.title}</span>
		{#if stats}<span class="n">{stats.nights}</span>{/if}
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
	/* Sung before and Your nights have no songs of their own to tile: their icon on the sunken square. */
	.ic {
		display: grid;
		place-items: center;
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-accent-add);
	}
	.ic :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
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
