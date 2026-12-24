<!-- ENC-NGW-006 (wide.md §4, r6 `spot-shelf`, `spot-list-crate`, `spot-shelf-none`): the head of a See all or a crate
  as a centre page. Under the page's Back and title: the list's art (its first song's), what it is ("Shelf", "Crate ·
  from Maya"), how many songs, then its actions in one row. The canvas's only; the phone keeps its title row. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';

	let {
		art,
		kind,
		meta,
		actions
	}: {
		/** The first song's art; none while the list is empty. */
		art?: Pick<SongView, 'id' | 'signColour' | 'art'>;
		kind: Snippet;
		meta?: string;
		actions?: Snippet;
	} = $props();
</script>

<div class="hero" data-region="list-hero">
	<SongArt song={art ?? null} size="tile" lit={!!art} />
	<div class="kind">{@render kind()}</div>
	{#if meta}<p>{meta}</p>{/if}
</div>
{#if actions}<div class="acts" data-region="list-actions">{@render actions()}</div>{/if}

<style>
	.hero {
		display: grid;
		justify-items: start;
		gap: var(--enc-space-3xs);
		min-width: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	/* r6's 72 px: a row's art and a gap. */
	.hero > :global(.art) {
		width: calc(var(--enc-size-art-row) + var(--enc-space-lg));
		height: calc(var(--enc-size-art-row) + var(--enc-space-lg));
		margin-bottom: var(--enc-space-sm);
	}
	.kind {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		min-width: 0;
	}
	p {
		margin: 0;
	}
	/* r6's `.btns`: the actions share the row's width. */
	.acts {
		display: flex;
		gap: var(--enc-space-sm);
	}
	.acts > :global(*) {
		flex: 1 1 0;
		min-width: 0;
	}
</style>
