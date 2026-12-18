<!-- G-24 §3.1 row 4, §3.3 row 3: the turn's song card. The art, the title (wraps, never truncates) and the artist; in a
  duet, "with Priya" joined to it by `SEP` (alone with no artist). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import type { PersonView, SongView } from '$lib/party/types';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';

	/** `over`: a line above the title (the after-song's "Your next song · you're 3rd", §3.4). `who`: the singers, ahead
	 *  of the artist (G-26's "Theo · The Killers", DL-BLD-184). */
	let {
		song,
		mate = null,
		over,
		who
	}: { song: SongView; mate?: PersonView | null; over?: string; who?: string } = $props();
</script>

<!-- `data-song-card` is the parity crop's hook (DL-BLD-10, as C2's), for the prototype's `.songcard`; it styles nothing. -->
<div class="wrap">
	<div class="song" data-region="turn-song" data-song-card="turn">
		<!-- The prototype's `art(s)`: a duet's record carries the duet mark, as on every song card. -->
		<SongArt song={song}
			>{#if song.duet}<Duet aria-hidden="true" />{/if}</SongArt
		>
		<div class="words">
			{#if over}<p class="artist"><span>{over}</span></p>{/if}
			<p class="title">{song.title}</p>
			<!-- #5195: no empty line for a song with no artist (an untagged local file) and no mate. -->
			{#if song.artist || mate || who}
				<p class="artist">
					<span>{[who, song.artist, mate && t.turn.up.withMate(mate.firstName)].filter(Boolean).join(SEP)}</span>
				</p>
			{/if}
		</div>
	</div>
</div>

<style>
	.song {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	.words {
		min-width: 0;
	}
	/* Reflow (SC 1.4.10): the art goes above the words when they would get only a sliver beside it. In em, so only
	   large text on a narrow phone (320 at 200 %) reaches it. */
	.wrap {
		container: turnsong / inline-size;
	}
	@container turnsong (width < 12em) {
		.song {
			flex-direction: column;
			align-items: flex-start;
		}
	}
	.title {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		/* The body's own colour, as the prototype's `.songcard b`, also inside a sheet whose text is quieter (G-26). */
		color: var(--enc-color-text-primary);
		/* One long word ("sweet-caroline") wraps too, rather than widening the card at 320 with 200 % text. */
		overflow-wrap: anywhere;
	}
	/* The small words sit in a body-size line, as the prototype's `.songcard span` does inside its `div`: the line
	   keeps the body text's height, so the card is as tall as the prototype's. */
	.artist {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.artist span {
		font-size: var(--enc-font-size-phone-small);
	}
</style>
