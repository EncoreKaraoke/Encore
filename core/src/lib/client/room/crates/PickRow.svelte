<!-- C-14's pick row (02 §7.0; C2's card has no tick, so this row is its own): the song's art with its lit edge, the
  title over the artist and its state note, and a tick box at the end. A pressed button, multi-select; the row and its
  box are the kit's TickRow. Search matches draw their letters in <mark> (C-SONG-03). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import type { SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import TickRow from '$lib/components/enc/tick-row/TickRow.svelte';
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

<!-- A grid item, so `shrink`: without it the title's longest word (it can't split, below) widens the sheet. -->
<TickRow kind="box" on={selected} gap="md" mark="sm" shrink data-song={song.id} onclick={ontoggle}>
	<SongArt song={song} size="row" />
	<span class="tx">
		<b data-song-meta>{@render marked(song.title)}</b>
		<span class="sub"
			>{@render marked(song.artist)}{#if note}{`${SEP}${t.room.addSongs[note]}`}{/if}</span
		>
	</span>
</TickRow>

<style>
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
</style>
