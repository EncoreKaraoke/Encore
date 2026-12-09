<!-- SHARED IdeaCard (C2 on the TV, compact): the art square Ringed in the song's sign colour, then why it's an idea,
  the song ("title - artist", one line then "..."), and "Add it on your phone" in words with the plus icon, never a
  button: ideas are hints (R2-22), so nothing here takes focus. `row` (T-10): 56 tall with a hairline, the flame in
  the art, and `ready` puts the Ready tag at the end. -->
<script lang="ts">
	import type { Song } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';

	let {
		song,
		why,
		sign,
		add = false,
		variant = 'compact',
		ready = false
	}: {
		song: Pick<Song, 'title' | 'artist'>;
		why?: string;
		sign: 'pink' | 'cyan' | 'orange' | 'lilac';
		add?: boolean;
		variant?: 'compact' | 'row';
		ready?: boolean;
	} = $props();
</script>

<div class="idea" data-idea data-variant={variant} style:--sign={`var(--enc-color-sign-${sign}-glow)`}>
	<span class="art" aria-hidden="true"
		>{#if variant === 'row'}<Flame class="flame" />{/if}</span
	>
	<span class="text">
		{#if why}<span class="why">{why}</span>{/if}
		<!-- One line then "...": the artist is the title's `::after`, in the secondary colour. -->
		<bdi class="song" data-artist={t.tv.t03.byArtist(song.artist)}>{song.title}</bdi>
		{#if add}<span class="add"><Plus class="icon" aria-hidden="true" />{t.tv.idea.add}</span>{/if}
	</span>
	{#if ready}<span class="tag" data-tag="ready"><Check class="tag-icon" aria-hidden="true" />{t.tv.tag.ready}</span
		>{/if}
</div>

<style>
	.idea {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-sm) var(--enc-space-lg);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-base);
		contain: layout paint;
	}
	/* T-10 §3: a hairline row, 56 tall (8 + 40 + 8). */
	[data-variant='row'] {
		padding: var(--enc-space-xs) var(--enc-space-base);
		box-shadow: inset 0 0 0 0.0625rem var(--enc-color-border-subtle);
	}
	.art {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.5rem;
		aspect-ratio: 1;
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-surface-raised);
		box-shadow: inset 0 0 0 0.125rem var(--sign);
	}
	.art :global(.flame) {
		width: 1.25rem;
		height: 1.25rem;
		color: var(--sign);
	}
	.text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.why,
	.add {
		font-size: var(--enc-font-size-tv960-secondary);
		color: var(--enc-color-text-secondary);
	}
	/* The why is one line over the song, as the song is (#4302). */
	.why,
	.song {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.song {
		font-size: var(--enc-font-size-tv960-name);
	}
	.song::after {
		content: attr(data-artist);
		color: var(--enc-color-text-secondary);
	}
	.add {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
	}
	.add :global(.icon) {
		width: 1.25rem;
		height: 1.25rem;
		color: var(--enc-color-accent-add);
	}
	/* The Ready tag (tv.css .tag): a pill on the ok plate, at the row's end. */
	.tag {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-inline-start: auto;
		padding: var(--enc-space-3xs) var(--enc-space-base);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-status-ok-plate);
		color: var(--enc-color-status-ok-fg);
		font-family: var(--enc-font-family-sign);
		font-weight: 700;
		font-size: var(--enc-font-size-tv960-secondary);
		white-space: nowrap;
	}
	.tag :global(.tag-icon) {
		width: 1em;
		height: 1em;
	}
</style>
