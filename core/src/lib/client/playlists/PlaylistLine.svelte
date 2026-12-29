<!-- G-12's playlist line (the prototype's `.plline`): the first three songs' art, overlapped, then the name and the count,
  and a chevron. One link, named "Road trip, 6 songs" (AT-10); the art is decoration. A song that left the library is
  blank art. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PlaylistSummary } from '$lib/party/phone-view';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { songViewOf } from '$lib/party/song-view';

	/** `flat`: the canvas's line (#6047, spot-playlists): no art, no fill, a rule under it. */
	let { playlist, href, flat = false }: { playlist: PlaylistSummary; href: string; flat?: boolean } = $props();
	// An empty list still shows one blank art.
	const arts = $derived(playlist.preview.length ? playlist.preview.slice(0, 3).map(songViewOf) : [null]);
</script>

<!-- The caller resolves `href`. -->
<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
<a class="plline" class:flat={flat} href={href} aria-label={`${playlist.name}, ${t.playlist.count(playlist.count)}`}>
	{#if !flat}
		<span class="stack" aria-hidden="true">
			{#each arts as song, i (song?.id ?? i)}<SongArt song={song} size="row" lit={!!song} />{/each}
		</span>
	{/if}
	<span class="tx" aria-hidden="true">
		<b>{playlist.name}</b>
		<span class="n">{t.playlist.count(playlist.count)}</span>
	</span>
	<span class="go" aria-hidden="true"><Back /></span>
</a>

<style>
	.plline {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		text-decoration: none;
		transition: background var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.plline:active {
		background: var(--enc-color-surface-pressed);
	}
	/* The art stack: each art after the first overlaps by 0.35 of a row art (§3.3). */
	.stack {
		display: flex;
		flex: none;
	}
	.stack :global(.art) {
		width: var(--enc-size-art-row);
		height: var(--enc-size-art-row);
		border-radius: var(--enc-radius-sm);
	}
	.stack :global(.art + .art) {
		margin-left: calc(var(--enc-size-art-row) * -0.35);
	}
	.tx {
		display: grid;
		flex: 1;
		min-width: 0;
		grid-template-columns: minmax(0, 1fr);
	}
	b {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
		/* RoT §3.9.8: wraps at spaces; a word wider than the line is cut with "…", never split. */
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	.n {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.go {
		flex: none;
		display: grid;
		color: var(--enc-color-text-secondary);
		transform: scaleX(-1);
	}
	.go :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* Flat: the row is the page's, the name in the body face. */
	.flat {
		padding-inline: 0;
		border-radius: 0;
		border-bottom: 1px solid var(--enc-color-border-subtle);
		background: none;
	}
	.flat b {
		font-family: inherit;
		font-weight: var(--enc-font-weight-regular);
		font-stretch: normal;
	}
	/* 320: one art, so the name keeps its width (R4A-22). */
	@media (width <= 22.5em) {
		.stack :global(.art + .art) {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.plline {
			transition: none;
		}
	}
</style>
