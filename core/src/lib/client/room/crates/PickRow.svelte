<!-- C-14's pick row (02 §7.0; C2's card has no tick, so this row is its own): the song's art with its lit edge, the
  title over the artist and its state note, and a tick box at the end. A pressed button, multi-select; ticked is
  shape and fill, never colour alone (DS-06). Search matches draw their letters in <mark> (C-SONG-03). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import type { SongView } from '$lib/party/types';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import { noteOf } from './add-songs';

	let {
		song,
		selected,
		query = '',
		ontoggle
	}: { song: SongView; selected: boolean; query?: string; ontoggle: () => void } = $props();

	const note = $derived(noteOf(song.state));

	/** The text split around the first match of the query, case-insensitive. */
	function parts(text: string): [string, string, string] {
		const q = query.trim();
		const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
		return i < 0 ? [text, '', ''] : [text.slice(0, i), text.slice(i, i + q.length), text.slice(i + q.length)];
	}
</script>

{#snippet marked(text: string)}
	{@const [before, hit, after] = parts(text)}{before}{#if hit}<mark>{hit}</mark>{/if}{after}
{/snippet}

<button type="button" class="pick" aria-pressed={selected} data-song={song.id} onclick={ontoggle}>
	<SongArt song={song} size="row" />
	<span class="tx">
		<b data-song-meta>{@render marked(song.title)}</b>
		<span class="sub"
			>{@render marked(song.artist)}{#if note}{`${SEP}${t.room.addSongs[note]}`}{/if}</span
		>
	</span>
	<span class="box" aria-hidden="true"
		>{#if selected}<Check />{/if}</span
	>
</button>

<style>
	/* §3: size.row tall; 2xs md 2xs 2xs; radius.row; surface.raised with a subtle line. */
	.pick {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		width: 100%;
		/* A grid item: without this its longest word (the title can't split, below) widens the sheet. */
		min-width: 0;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-2xs) var(--enc-space-md) var(--enc-space-2xs) var(--enc-space-2xs);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition:
			background var(--enc-motion-duration-tap) var(--enc-motion-easing-out),
			border-color var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.pick[aria-pressed='true'] {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-surface-pressed);
	}
	.tx {
		display: grid;
		flex: 1;
		min-width: 0;
		/* One column no wider than the text's own box: an auto one grows to the longest word, past the tick box. */
		grid-template-columns: minmax(0, 1fr);
	}
	/* RoT §3.9.8: wrap only at spaces; a word wider than the column is cut with "…", never split. */
	b,
	.sub {
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	.sub {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* C2's match look (C-SONG-03): bold, underlined in the add colour, never colour alone. */
	mark {
		background: none;
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-black);
		text-decoration: underline;
		text-decoration-color: var(--enc-color-accent-add);
		text-underline-offset: 0.18em;
	}
	.box {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: var(--enc-radius-xs);
		border: var(--enc-border-tube) solid var(--enc-color-border-strong);
		color: var(--enc-color-text-on-neon);
		transition: background var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.pick[aria-pressed='true'] .box {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-accent-add);
	}
	.box :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	@media (prefers-reduced-motion: reduce) {
		.pick,
		.box {
			transition: none;
		}
	}
</style>
