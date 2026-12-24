<!-- C-14's row (ENC-NGSET-006 settings-crate-add): the song's art with its lit edge, the title over the artist and its
  state note, and a round ＋ at the end that adds it to the crate at once. Once in, the ＋ is a ✓ and does nothing.
  While an add is on its way its ＋ spins, and every other ＋ dims and takes no tap until it lands.
  Search matches draw their letters in <mark> (C-SONG-03). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import type { SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import { noteOf } from './add-songs';

	let {
		song,
		added,
		busy = false,
		waiting = false,
		query = '',
		onadd
	}: {
		song: SongView;
		added: boolean;
		/** This row's add is on its way: the ＋ spins. */
		busy?: boolean;
		/** Another row's add is on its way: this ＋ is off until it lands, and looks it. */
		waiting?: boolean;
		query?: string;
		onadd: () => void;
	} = $props();

	const note = $derived(noteOf(song.state));
	const a = t.room.addSongs;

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

<div class="row" data-song={song.id} data-added={added || undefined}>
	<SongArt song={song} size="row" />
	<span class="tx">
		<b data-song-meta>{@render marked(song.title)}</b>
		<span class="sub"
			>{@render marked(song.artist)}{#if note}{`${SEP}${a[note]}`}{/if}</span
		>
	</span>
	<button
		type="button"
		class="plus"
		class:in={added}
		class:wait={waiting && !added && !busy}
		aria-label={added ? a.addedOne(song.title) : a.addOne(song.title)}
		aria-disabled={added || busy || waiting || undefined}
		aria-busy={busy || undefined}
		onclick={() => !added && !busy && !waiting && onadd()}
		>{#if added}<Check aria-hidden="true" />{:else if busy}<span class="spin" aria-hidden="true"></span>{:else}<Plus
				aria-hidden="true"
			/>{/if}</button
	>
</div>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	.tx {
		display: grid;
		flex: 1;
		min-width: 0;
		/* One column no wider than the text's own box: an auto one grows to the longest word, past the ＋. */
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
	/* The mock's round `.plus`: the add colour's ring; in, it fills. */
	.plus {
		appearance: none;
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		padding: 0;
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-accent-add);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-accent-add);
		cursor: pointer;
	}
	.plus.in {
		background: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
		cursor: default;
	}
	.plus :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* Another add is on its way: the ring dims and takes no tap until it lands. */
	.plus.wait {
		border-color: var(--enc-color-border-subtle);
		color: var(--enc-color-text-secondary);
		cursor: progress;
	}
	/* This one's on its way: SettingsRow's Saving… ring. */
	.spin {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		border-radius: 50%;
		border: var(--enc-border-line) solid currentColor;
		border-right-color: transparent;
		animation: spin var(--enc-motion-duration-spin) linear infinite;
	}
	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
</style>
