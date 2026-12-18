<!-- C2 Song card (02 C2), tile and row: pixel for pixel the prototype's `tile()` / `row()` (app.js) and `.tile` / `.srow` (app.css),
  which the owner kept as it is (F19). The open area and Add are separate buttons (C-SONG-01); data-song-card and
  data-song-id are the parity crops' hooks (C-SONG-04) and style nothing. Not used on /tv (C-SONG-02). -->
<script lang="ts" module>
	import type { Component } from 'svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Cloud from '$lib/components/enc/icons/Cloud.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';

	/** The icon names a TagView may carry (D-36), by sprite id. */
	export const TAG_ICONS: Record<string, Component<{ 'aria-hidden'?: boolean | 'true' | 'false' }>> = {
		alert: Alert,
		check: Check,
		clock: Clock,
		cloud: Cloud,
		duet: Duet,
		pause: Pause
	};
</script>

<script lang="ts">
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import type { SongId, SongView } from '$lib/party/types';
	import AddButton from './AddButton.svelte';
	import SongArt from './SongArt.svelte';

	interface Props {
		song: SongView;
		layout: 'tile' | 'row';
		added?: boolean;
		mine?: boolean;
		/** Search: the matched letters, drawn as <mark> (C-SONG-03). */
		query?: string;
		onopen: (id: SongId) => void;
		onadd: (id: SongId) => Promise<void> | void;
		onmine?: (id: SongId) => void;
	}
	let { song, layout, added, mine, query = '', onopen, onadd, onmine }: Props = $props();

	// A tile shows one tag, and only for a song that isn't ready; a row shows up to two (app.js tagsFor).
	const tags = $derived(
		layout === 'tile' ? (song.state === 'ready' ? [] : song.tags.slice(0, 1)) : song.tags.slice(0, 2)
	);

	/** The text split around the first match of the query, case-insensitive. */
	function parts(text: string): [string, string, string] {
		const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
		return i < 0 ? [text, '', ''] : [text.slice(0, i), text.slice(i, i + query.length), text.slice(i + query.length)];
	}
</script>

{#snippet marked(text: string)}
	{@const [before, hit, after] = parts(text)}{before}{#if hit}<mark>{hit}</mark>{/if}{after}
{/snippet}

{#snippet tagList()}
	{#each tags as tag (tag.label)}<Tag
			label={tag.label}
			variant={tag.variant}
			icon={tag.icon ? TAG_ICONS[tag.icon] : undefined}
			spoken={tag.spoken}
			short={layout === 'row' ? tag.short : undefined}
		/>{/each}
{/snippet}

{#if layout === 'tile'}
	<div class="tile" data-song-card="tile" data-song-id={song.id}>
		<button type="button" class="open" onclick={() => onopen(song.id)}>
			<SongArt song={song} size="tile" lit={!song.online}
				>{#if song.online}<Cloud />{:else if song.duet}<Duet />{/if}</SongArt
			>
			<b data-song-meta>{song.title}</b>
			<span class="ar" data-song-meta>{song.artist}</span>
			{#if tags.length}<span class="tags">{@render tagList()}</span>{/if}
		</button>
		<AddButton song={song} added={added} mine={mine} onadd={() => onadd(song.id)} onmine={() => onmine?.(song.id)} />
	</div>
{:else}
	<div class="srow" class:cant={song.state === 'cant'} data-song-card="row" data-song-id={song.id}>
		<button type="button" class="open" onclick={() => onopen(song.id)}>
			<SongArt song={song} size="row" lit={!song.online}
				>{#if song.online}<Cloud />{:else if song.duet}<Duet />{/if}</SongArt
			>
			<span class="tx">
				<b data-song-meta>{@render marked(song.title)}</b>
				<!-- R5-15: the year stays on the Song sheet, not in list rows. -->
				<span class="ar" data-song-meta>{@render marked(song.artist)}</span>
				<span class="tags">{@render tagList()}</span>
			</span>
		</button>
		<AddButton song={song} added={added} mine={mine} onadd={() => onadd(song.id)} onmine={() => onmine?.(song.id)} />
	</div>
{/if}

<style>
	/* The prototype's body text, which its cards inherit (app.css `body`); a card brings it wherever it is placed. */
	.tile,
	.srow {
		font-size: var(--enc-font-size-phone-body);
		line-height: var(--enc-font-line-height-body);
	}
	/* RoT §3.9.8: names wrap only at spaces; a word wider than its line is cut with "…", never split. */
	.tile b,
	.srow .tx b,
	.srow .tx .ar {
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-3xs);
	}
	.open {
		appearance: none;
		border: 0;
		background: transparent;
		padding: 0;
		text-align: left;
		cursor: pointer;
		color: var(--enc-color-text-primary);
	}

	.tile {
		flex: none;
		width: var(--enc-size-tile-rail);
		display: flex;
		flex-direction: column;
		position: relative;
		scroll-snap-align: start;
	}
	.tile .open {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-2xs);
		border-radius: var(--enc-radius-row);
	}
	.tile .open:active :global(.art) {
		filter: brightness(0.8);
	}
	.tile b {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
		line-height: var(--enc-font-line-height-snug);
		font-stretch: condensed;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	:global(html[data-text='130']) .tile b {
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}
	.tile .ar {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.tile .tags {
		margin-top: var(--enc-space-3xs);
	}
	.tile :global(.add) {
		position: absolute;
		right: var(--enc-space-2xs);
		top: calc(var(--enc-size-tile-rail) - var(--enc-size-tap) - var(--enc-space-2xs));
	}

	.srow {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: calc(var(--enc-size-row) + var(--enc-space-2xs));
		padding: var(--enc-space-xs);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		min-width: 0;
		/* DL-BLD-79 (#4449 review): the text never shrinks below its longest word, so when that word and Add don't fit on
		   one line (G-07 at 320 × 130 %: "Wonderwall", "Winehouse"), Add drops to the row's end under it. A word
		   wider than the row itself is cut with "…" at the row's width (`cqi`), so the row never widens the page. */
		flex-wrap: wrap;
		container-type: inline-size;
	}
	.srow > :global(.add) {
		margin-left: auto;
	}
	.srow .open {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		flex: 1;
		border-radius: var(--enc-radius-sm);
	}
	.srow .tx b,
	.srow .tx .ar {
		max-width: calc(100cqi - var(--enc-size-art-row) - var(--enc-space-md));
	}
	.srow:has(.open:active) {
		background: var(--enc-color-surface-bezel);
	}
	.srow .tx {
		flex: 1;
		min-width: 0;
	}
	/* A row's title wraps in full; only tiles keep their clamp (R4A-19, app.css `.srow .tx b`). */
	.srow .tx b {
		display: block;
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-snug);
	}
	/* A row's tag stays one line inside the text column, cut with "…" where the column is narrower, rather than fold
	   into a tall blob or run under Add. The tags that would be cut at 320 × 130 % have a short form (below). */
	/* `width: 0; min-width: 100%`: the tags fill the text column but add nothing to its size, so a one-line tag never
	   widens the text past its longest word and pushes Add under it. */
	.srow .tags {
		width: 0;
		min-width: 100%;
	}
	/* A tile's tag too: "To make" ran past its tile at 320 × 200 % (#5804 review). */
	.tags :global(.tag) {
		max-width: 100%;
		min-width: 0;
	}
	.tags :global(.tag .t),
	.tags :global(.tag .t-short) {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* "✓ Added" keeps Add's side slot: where the row is too narrow for its word beside the text (320 × 130 %), it is the
	   ✓ circle, as a song that becomes yours on screen is (its label still says Added). A row's content box is 16em at
	   320 × 100 %, 18.4em at 360 × 100 %, and 11.6 and 13.5em at 320 and 360 × 130 %. */
	@container (width < 17em) {
		.srow > :global(.add[data-pill]) {
			width: var(--enc-size-tap);
			padding: 0;
			justify-content: center;
		}
		.srow > :global(.add[data-pill] .word) {
			display: none;
		}
	}
	/* A tag with a short form shows it where the full one would be cut: 320 × 130 % (11.6em) says "Sung 6×", not
	   "Sung 6× …", while 360 × 130 % (13.5em) and 100 % still fit the full one. It is always read whole. */
	@container (width < 12.5em) {
		.srow .tags :global(.tag:has(.t-short) .t) {
			display: none;
		}
		.srow .tags :global(.tag .t-short) {
			display: inline;
		}
	}
	/* Artists wrap rather than cut off (R4A-19, app.css `.srow .tx .ar`). */
	.srow .tx .ar {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		display: block;
		white-space: normal;
	}
	.srow .tags {
		margin-top: var(--enc-space-3xs);
	}
	.srow.cant .tx b {
		color: var(--enc-color-text-secondary);
	}

	mark {
		background: none;
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-black);
		text-decoration: underline;
		text-decoration-color: var(--enc-color-accent-add);
		text-underline-offset: 0.18em;
	}

	/* Wide (breakpoint.wide, 64em): a tile's tag reads as a meta line, not a chip (app.css wide `.tile .tag`). */
	@media (min-width: 64em) {
		.tile .tags :global(.tag) {
			background: transparent;
			padding: 0;
			font-size: var(--enc-font-size-phone-min);
			white-space: normal;
		}
	}
</style>
