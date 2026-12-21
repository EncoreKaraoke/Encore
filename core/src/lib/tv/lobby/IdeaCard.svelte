<!-- SHARED IdeaCard (C2 on the TV, compact): the art square Ringed in the song's sign colour, then why it's an idea,
  the song ("title - artist", one line then "..."); `add` puts the plus icon in the art square, with "Add it on your
  phone" as its accessible name and no drawn words (DL-OWN-28), never a button: ideas are hints (R2-22), so nothing
  here takes focus. `row` (T-10): 56 tall with a hairline, the flame in
  the art, and no Ready tag: every row T-10 shows is ready. -->
<script lang="ts">
	import type { Song } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';

	let {
		song,
		why,
		sign,
		add = false,
		variant = 'compact'
	}: {
		song: Pick<Song, 'title' | 'artist'>;
		why?: string;
		sign: 'pink' | 'cyan' | 'orange' | 'lilac';
		add?: boolean;
		variant?: 'compact' | 'row';
	} = $props();
</script>

<div class="idea" data-idea data-variant={variant} style:--sign={`var(--enc-color-sign-${sign}-glow)`}>
	{#if add}
		<!-- DL-OWN-28: the plus alone says "add it", so the words are its accessible name, not drawn. -->
		<span class="art" role="img" aria-label={t.tv.idea.add} data-idea-add><Plus class="plus" aria-hidden="true" /></span
		>
	{:else}
		<span class="art" aria-hidden="true"
			>{#if variant === 'row'}<Flame class="flame" />{/if}</span
		>
	{/if}
	<span class="text">
		{#if why}<span class="why">{why}</span>{/if}
		<!-- One line: the title, then the artist (an `::after`, in the secondary colour) in what the title leaves, each
		  with its own "...". -->
		<span class="song" data-song-meta
			><bdi class="title" data-tv-role="title">{song.title}</bdi><span class="by"
				><span class="artist" data-artist={t.tv.t03.byArtist(song.artist)}></span></span
			></span
		>
	</span>
</div>

<style>
	.idea {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-sm) var(--enc-space-lg);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		/* The prototype's `.tcard` edge, 1 px (T-02 §3, DL-BLD-177; T-10's rows). */
		box-shadow: inset 0 0 0 var(--enc-border-tv-hairline) var(--enc-color-border-subtle);
		contain: layout paint;
	}
	/* T-10 §3: a row 56 tall (8 + 40 + 8). */
	[data-variant='row'] {
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	.art {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.5rem;
		aspect-ratio: 1;
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-surface-raised);
		box-shadow: inset 0 0 0 var(--enc-border-tv-tube) var(--sign);
	}
	.art :global(.flame) {
		width: 1.25rem;
		height: 1.25rem;
		color: var(--sign);
	}
	/* The rest of the card: the artist's box has no width of its own (a size container), so the text can't be sized
	   by its content. */
	.text {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		min-width: 0;
	}
	.why {
		font-size: var(--enc-font-size-tv960-secondary);
		color: var(--enc-color-text-secondary);
	}
	/* The why is one line over the song, as the song is (#4302). */
	.why,
	.title,
	.artist {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.song {
		display: flex;
		min-width: 0;
		font-size: var(--enc-font-size-tv960-name);
	}
	/* The title shrinks only past the line; the artist takes what it leaves (a 0 basis), so a long title leaves none. */
	.title {
		flex: 0 1 auto;
		min-width: 0;
	}
	.by {
		container: by / inline-size;
		flex: 1 1 0;
		min-width: 0;
	}
	/* `pre`: the leading space of " - {artist}" is kept beside the title. */
	.artist {
		display: block;
		white-space: pre;
		color: var(--enc-color-text-secondary);
	}
	.artist::after {
		content: attr(data-artist);
	}
	/* An artist left room for a letter or two (" - …") says nothing, so it goes (#4218's rule for the line card). */
	@container by (width < 3em) {
		.artist {
			display: none;
		}
	}
	/* The plus, 24 in `accent.add`, in the art square (T-02 §3, DL-OWN-28). */
	.art :global(.plus) {
		width: 1.5rem;
		height: 1.5rem;
		color: var(--enc-color-accent-add);
	}
</style>
