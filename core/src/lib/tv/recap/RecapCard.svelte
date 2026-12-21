<!-- SHARED RecapCard (T-11 §3, T-12): one recap card, a title over a stat or the loudest song, then its sub line.
  `loud` is Ringed in the cheer accent: the song (2 lines then "…") and a row of the singer's chip with "{n} people
  cheered"; with no singer named it is the song only (OD-12). Each card repaints only itself. -->
<script lang="ts">
	import type { RecapSong } from '$lib/party/tv-view';
	import type { PersonView } from '$lib/party/types';
	import TvChip from '../chips/TvChip.svelte';

	let {
		kind,
		title,
		stat,
		sub,
		song,
		singer,
		partner
	}: {
		kind: 'songs' | 'loud' | 'cheers';
		title: string;
		stat?: number;
		/** None under Cheers tonight (the lean copy): the number alone. */
		sub?: string;
		song?: RecapSong;
		singer?: PersonView;
		partner?: PersonView;
	} = $props();
</script>

<div class="card" data-recap-card={kind} data-ring={kind === 'loud' ? '' : undefined}>
	<h2 class="title">{title}</h2>
	{#if song}
		<p class="song" data-song-meta><bdi>{song.title}</bdi></p>
		<div class="who">
			{#if singer}<TvChip person={singer} partner={partner} size="md" />{/if}
			<p class="sub">{sub}</p>
		</div>
	{:else}
		{#if stat !== undefined}<p class="stat" data-stat>{stat}</p>{/if}
		{#if sub}<p class="sub">{sub}</p>{/if}
	{/if}
</div>

<style>
	/* T-11 §3: surface.base, a hairline, padding 16 / 19, parts 12.8 apart. DL-BLD-85 (#3862): a fixed three-row grid
	   (title, stat, sub), so every card's figure sits at one height and a missing part leaves its row empty. */
	.card {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto 1fr auto;
		gap: var(--enc-space-md);
		min-inline-size: 0;
		padding: var(--enc-space-base) 1.1875rem;
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		box-shadow: inset 0 0 0 var(--enc-border-tv-hairline) var(--enc-color-border-subtle);
		contain: layout paint;
	}
	[data-ring] {
		box-shadow: inset 0 0 0 var(--enc-border-tv-tube) var(--enc-color-accent-cheer);
	}
	p,
	h2 {
		margin: 0;
	}
	.title {
		grid-row: 1;
	}
	.stat,
	.song {
		grid-row: 2;
	}
	.card > .sub,
	.who {
		grid-row: 3;
	}
	.title {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-tv960-name);
	}
	.stat {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-tv960-sign);
		font-variant-numeric: tabular-nums;
		line-height: var(--enc-font-line-height-numeral);
	}
	.song {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-tv960-lyric-dim);
		line-height: var(--enc-font-line-height-tight);
	}
	.song,
	.sub {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.sub {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-md);
		min-inline-size: 0;
	}
	/* The chip is held to its card, so a long name ends in its own "…" (TV-09) rather than past the Ring. */
	.who > :global(.chip) {
		max-inline-size: 100%;
	}
</style>
