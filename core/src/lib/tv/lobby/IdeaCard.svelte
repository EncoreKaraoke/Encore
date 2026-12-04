<!-- SHARED IdeaCard (C2 on the TV, compact): the art square Ringed in the song's sign colour, then why it's an idea,
  the song ("title - artist", one line then "..."), and "Add it on your phone" in words with the plus icon, never a
  button: ideas are hints (R2-22), so nothing here takes focus. -->
<script lang="ts">
	import type { Song } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import Plus from '$lib/components/enc/icons/Plus.svelte';

	let {
		song,
		why,
		sign,
		add = false
	}: {
		song: Pick<Song, 'title' | 'artist'>;
		why?: string;
		sign: 'pink' | 'cyan' | 'orange' | 'lilac';
		add?: boolean;
	} = $props();
</script>

<div class="idea" data-idea style:--sign={`var(--enc-color-sign-${sign}-glow)`}>
	<span class="art" aria-hidden="true"></span>
	<span class="text">
		{#if why}<span class="why">{why}</span>{/if}
		<!-- One line then "...": the artist is the title's `::after`, in the secondary colour. -->
		<bdi class="song" data-artist={` - ${song.artist}`}>{song.title}</bdi>
		{#if add}<span class="add"><Plus class="icon" aria-hidden="true" />{t.tv.idea.add}</span>{/if}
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
		contain: layout paint;
	}
	.art {
		flex: none;
		width: 2.5rem;
		aspect-ratio: 1;
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-surface-raised);
		box-shadow: inset 0 0 0 0.125rem var(--sign);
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
	.song {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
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
</style>
