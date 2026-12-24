<!-- ENC-NGTV-002 (next-gen tv.md §2, §4; T-02): the Between stage, under the one header. The hero hangs from one fixed
  top, so the name never moves between phases or header states: the next singer in their colour, Song · Artist, then
  the two after them and "+ N more"; with an empty line, "Who's next?". One visual box on the right holds the QR
  (the after-song cheers take it for ~3 s in ENC-NGTV-005). Offline (the header's Reconnecting), the name and QR dim. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import type { PersonView } from '$lib/party/types';
	import NeonWord from '../signs/NeonWord.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import TvQr from '../qr/TvQr.svelte';
	import HeldTag from '../lobby/HeldTag.svelte';

	type Turn = { who: PersonView; partner?: PersonView };

	let {
		next,
		then = [],
		more = 0,
		qrSvg,
		code,
		dim = false
	}: {
		/** The next turn and its song; null when the line is empty. `picking`: they're choosing another song (the song
		 *  isn't shown); `held`: it waits for a maker (D-12). */
		next: (Turn & { song: { title: string; artist?: string }; status?: 'picking' | 'held' }) | null;
		/** The turns after it; the first two show. */
		then?: Turn[];
		/** How many more wait past those two. */
		more?: number;
		qrSvg: string | null;
		/** The room code as stored ("PINE42"). */
		code: string;
		/** The box dropped (the header reads Reconnecting): the name goes out and the QR waits at opacity.away. */
		dim?: boolean;
	} = $props();

	const shown = $derived(then.slice(0, 2));
</script>

<div class="stage" data-tv-between data-phase={next ? 'next' : 'empty'} data-dim={dim ? '' : undefined}>
	<div class="hero" data-box="hero">
		{#if next}
			<div class="name" data-box="name">
				<NeonWord
					text={t.tv.t03.who(next.who.firstName, next.partner?.firstName)}
					size="sign"
					glow={next.who.slot}
					name
				/>
			</div>
			{#if next.status === 'picking'}
				<span class="sa" data-song-line><em class="ti">{t.tv.line.picking}</em></span>
			{:else}
				<!-- A held turn's On hold is the next singer's own state, whole after the song (DL-BLD-173). -->
				<span class="sa" data-song-line data-song-meta>
					<bdi class="ti">{next.song.title}</bdi>{#if next.song.artist}<span class="sep" aria-hidden="true"></span><bdi
							class="ar">{next.song.artist}</bdi
						>{/if}{#if next.status === 'held'}<HeldTag />{/if}
				</span>
			{/if}
			{#if shown.length}
				<div class="then" role="list" aria-label={t.tv.t03.then}>
					{#each shown as turn, i (turn.who.id)}
						<span class="tn" role="listitem"
							><b>{i + 2}</b><TvChip person={turn.who} partner={turn.partner} size="md" /></span
						>
					{/each}
					{#if more > 0}<span class="more">{t.tv.t02.more(more)}</span>{/if}
				</div>
			{/if}
		{:else}
			<div class="name free" data-box="name">
				<NeonWord text={t.tv.between.whosNext} size="sign" glow="phase" />
			</div>
		{/if}
	</div>
	<div class="vis" data-box="vis">
		<TvQr svg={qrSvg} code={code} size="tv-mid" />
	</div>
</div>

<style>
	/* tv.md §4 No jumps: the hero's fixed top and the visual box's fixed width keep every rect in every phase. */
	.stage {
		display: flex;
		gap: var(--enc-space-3xl);
		block-size: 100%;
		padding-block-start: var(--enc-space-xl);
		box-sizing: border-box;
		min-block-size: 0;
	}
	.hero {
		display: flex;
		flex: 1 1 0;
		flex-direction: column;
		gap: var(--enc-space-sm);
		min-inline-size: 0;
		padding-block-start: 3.5rem;
	}
	.name {
		white-space: nowrap;
	}
	/* "Who's next?" breaks onto two lines, as the sign it is. */
	.free {
		max-inline-size: 4.6em;
		font-size: var(--enc-font-size-tv960-sign);
		white-space: normal;
	}
	/* Song · Artist on one line: the title holds, the artist gives way first. */
	.sa {
		display: flex;
		max-inline-size: 100%;
		min-inline-size: 0;
		font-size: var(--enc-font-size-tv960-name);
		line-height: var(--enc-font-line-height-tv-name);
		white-space: nowrap;
	}
	.sa .ti {
		flex: none;
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--enc-color-text-secondary);
	}
	/* With On hold whole after it, the title may give way too, but only once the artist is cut to nothing. */
	.sa:has(> :global([data-held])) .ti {
		flex: 0 0.001 auto;
		min-inline-size: 0;
	}
	.sa > :global([data-held]) {
		margin-inline-start: 0.4em;
	}
	.sa .ar {
		flex: 0 1 auto;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--enc-color-text-secondary);
	}
	/* A drawn disc, not a glyph: the TV draws no sign outside ASCII (AR-37). */
	.sep {
		flex: none;
		align-self: center;
		inline-size: 0.2em;
		block-size: 0.2em;
		margin-inline: 0.4em;
		border-radius: 50%;
		background: var(--enc-color-text-secondary);
	}
	/* Two duets can outrun the hero. As in TvChip (#4445), each part's track grows from 0 in step with the others' until
	   it holds the whole part, so the short ones ("+ N more", a short duet) stay whole before a long chip cuts its names. */
	.then {
		display: grid;
		grid-auto-columns: minmax(0, max-content);
		grid-auto-flow: column;
		align-items: center;
		justify-content: start;
		gap: var(--enc-space-lg);
		margin-block-start: var(--enc-space-2xl);
		white-space: nowrap;
	}
	.tn {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-inline-size: 0;
	}
	.tn > :global(.chip.tv-chip) {
		flex: 0 1 auto;
	}
	.tn b {
		color: var(--enc-color-text-secondary);
		font: var(--enc-font-weight-bold) var(--enc-font-size-tv960-name) / var(--enc-font-line-height-tv-name)
			var(--enc-font-family-sign);
	}
	.more {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.vis {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 15rem;
		box-shadow: inset var(--enc-border-tv-hairline) 0 0 var(--enc-color-border-subtle);
	}
	/* The visual box's QR is the handoff's 11rem, larger than T-02's mid plate: the one thing on the right. */
	.vis :global([data-size='tv-mid']) {
		inline-size: 11rem;
	}
	/* No box, no joining (tv.md §4 Header states): the QR waits at opacity.away; the name's sign goes out to secondary
	   ink, so dimmed words still read at 4.5:1 (QA-08), and the lines under it are secondary already. */
	[data-dim] .vis {
		opacity: var(--enc-opacity-away);
	}
	[data-dim] .name :global(.word) {
		color: var(--enc-color-text-secondary);
		text-shadow: none;
	}
</style>
