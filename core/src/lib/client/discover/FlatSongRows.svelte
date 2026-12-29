<!-- ENC-NGRM-002 (AT-RM-04; NG-059, NG-060): a list's songs as flat rows, on the phone and, for See all and a crate, on
  the canvas (ENC-NGW-006, r6 `spot-shelf`, `spot-list-crate`). A row swipes or taps + to add (G-05's
  Add: one `line.add` through the ops queue, so it stays offline and queues, AR-23, as the cards' did), its body opens
  G-10's sheet, and its ⋯ has Add,
  Save, Sing with someone and Report a problem, as Sung before's. A song the room can't play has no Add. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SONG_ROW_WORDS } from '$lib/copy/kit';
	import type { SongView } from '$lib/party/types';
	import { SEP } from '$lib/text/dots';
	import type { AddSong } from '$lib/client/songs/add.svelte';
	import { keepRowFocus } from '$lib/client/shell/focus';
	import { openDuetSheet, openReportHere, openSaveSheet, openSongSheet } from '$lib/client/shell/history.svelte';
	import SongRow from '$lib/components/enc/song-row/SongRow.svelte';
	import EncPopover from '$lib/components/enc/popover/EncPopover.svelte';
	import type { RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';

	let {
		songs,
		adder,
		list = $bindable(null)
	}: { songs: SongView[]; adder: AddSong; list?: HTMLElement | null } = $props();

	// In the line once the room has it (as Sung before's): an Add on its way keeps its button, so a refusal's popup
	// (G-06) gives focus back to it.
	const inLine = (id: string) => adder.mine.has(id);
	// Each row's Add and ⋯ name its own song, as Search's.
	const wordsOf = (song: SongView) => ({
		...SONG_ROW_WORDS,
		add: t.song.add.label(song.title, song.artist),
		menu: t.song.more(song.title),
		...(song.state === 'cant' && { banned: '' })
	});
	// The artist, then the card's tags in words (#5160's clock "7 min" or "To make", Duet, "Sung 6× here"), so a
	// flat row still says why a song can't be sung at once.
	const subOf = (song: SongView) => [song.artist, ...song.tags.map((x) => x.label)].filter(Boolean).join(SEP);
	function add(song: SongView): void {
		if (adder.mine.has(song.id)) adder.dup();
		else adder.add(song);
	}

	let menu = $state<{ song: SongView; opener: HTMLElement } | null>(null);
	function itemsOf(song: SongView): RowMenuItem[] {
		const add_: RowMenuItem[] =
			song.state === 'cant'
				? []
				: [
						{
							label: inLine(song.id) ? t.search.row.inLine : t.search.row.add,
							icon: Plus,
							disabled: inLine(song.id),
							onselect: () => add(song)
						}
					];
		return [
			...add_,
			{ label: t.turn.yours.save, icon: Heart, onselect: () => openSaveSheet(song.id) },
			{ label: t.duet.who.label, icon: Duet, onselect: () => openDuetSheet(song.id, true) },
			{ label: t.song.page.report, icon: Alert, onselect: () => openReportHere(song.id), apart: true }
		];
	}
</script>

<!-- #4999: a row that leaves Ready now while it holds focus hands it to the next row. -->
<ul class="rows" data-region="browse-list" bind:this={list} use:keepRowFocus>
	{#each songs as song, i (song.id)}
		<li>
			<SongRow
				song={song}
				sub={subOf(song)}
				words={wordsOf(song)}
				status={song.state === 'cant' ? 'banned' : inLine(song.id) ? 'inline' : 'ready'}
				peek={i === 0}
				onopen={() => openSongSheet(song.id)}
				onadd={() => add(song)}
				onmore={(opener) => (menu = { song, opener })}
				menuOpen={menu?.song.id === song.id}
			/>
		</li>
	{/each}
</ul>

{#if menu}
	<EncPopover label={t.search.row.menu} items={itemsOf(menu.song)} opener={menu.opener} onclose={() => (menu = null)} />
{/if}

<style>
	/* Flat rows across the column, hairlines between (as Sung before's). */
	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		margin: 0 calc(var(--enc-space-base) * -1);
		padding: 0;
		list-style: none;
	}
	.rows li + li {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* The canvas's centre page pads nothing, so the rows sit in the column as they are (as Search's). */
	:global(.enc-canvas) .rows {
		margin-inline: 0;
	}
</style>
