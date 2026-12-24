<!-- A picture of the TV's lyric stage with the room's TV look (C-04 §3, §4): the singer's chip, the line being sung
  with the sung part in their colour (Fill in colour), a dot at the cut (Bouncing dot) or the whole line (Whole line),
  and the lines around it. Drawn here from the settings, never from the TV's own code (AR-06). Sizes are in container
  units, so the words scale with the picture. `overlay` draws what a page adds to the picture,
  `aria-hidden` with it: its items sit in a row under the lines, and an absolute one is placed against the picture
  (C-06: the Next and QR pills in the row; the cheers pill and the progress bar absolute).
  `behind` (ENC-NGSET-004) draws what is behind the words with C-05's washes; without it, the TV's own picture.
  shortcut: C-05 draws its own small pictures in PicturePicker rather than here. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { TvBehind, TvLyricsSettings } from '$lib/party/phone-view';
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import { sungSplit } from './tv-lyrics';

	let {
		lyr,
		singer,
		overlay,
		at = 1,
		sung,
		behind
	}: {
		lyr: TvLyricsSettings;
		behind?: TvBehind;
		singer: PersonView | null;
		overlay?: Snippet;
		/** Which line is being sung, and how much of it (`sungSplit`'s share). */
		at?: number;
		sung?: number;
	} = $props();

	const lines = t.room.tvPreview.lines;
	const cap = (s: string) => (lyr.caps === 'caps' ? s.toUpperCase() : s);
	const i = $derived(lines[at] === undefined ? 1 : at);
	const cur = $derived(lines[i] ?? '');
	const parts = $derived(sungSplit(cur, sung));
	const around = $derived(+lyr.lines);
	// The faded lines follow the line being sung: one before it, then one or two after.
	const before = $derived(around >= 1 ? lines[i - 1] : undefined);
	const after = $derived(lines.slice(i + 1, i + 1 + around));
</script>

<figure
	class="tvbig sz-{lyr.size} ft-{lyr.font}"
	style:--c={singer ? slotColour(singer.slot) : 'var(--enc-color-accent-add)'}
	data-style={lyr.style}
	data-behind={behind}
>
	<figcaption class="vh">{t.room.tvPreview.caption}</figcaption>
	{#if behind === 'viz'}
		<span class="viz" aria-hidden="true"
			>{#each [30, 60, 45, 75, 40] as h, k (k)}<i style:height="{h}%"></i>{/each}</span
		>
	{/if}
	<!-- Decorative, as the lines are: the caption names the figure (#5127). -->
	{#if singer}<span class="who" aria-hidden="true"><SingerChip person={singer} size="sm" truncate /></span>{/if}
	<div class="lines" aria-hidden="true">
		{#if before}<p class="dim">{cap(before)}</p>{/if}
		<p class="now">
			{#if lyr.style === 'line'}<span class="sg">{cap(cur)}</span>
			{:else if lyr.style === 'bounce'}{cap(parts[0])}<span class="dot"></span>{cap(parts[1])}
			{:else}<span class="sg">{cap(parts[0])}</span>{cap(parts[1])}{/if}
		</p>
		{#each after as l, k (k)}<p class="dim">{cap(l)}</p>{/each}
	</div>
	{#if overlay}<div class="overlay" aria-hidden="true">{@render overlay()}</div>{/if}
</figure>

<style>
	.tvbig {
		position: relative;
		margin: 0;
		container-type: inline-size;
		aspect-ratio: 16 / 9;
		border-radius: var(--enc-radius-sm);
		/* `clip`, not `hidden`: not a scroll container, so the 16:9 is a floor and the picture grows rather than cut a
		   line when Huge words and the chip's row outgrow it (#3816). */
		overflow: clip;
		/* The chip has a row above the lines and the overlay one below (#3816): they size with the page's text, the lines
		   with the picture, so laid over the lines they covered them at 320. The lines centre in between. */
		display: grid;
		grid-template-rows: auto 1fr auto;
		/* The picture's width, never its content's: the overlay row's pills shrink into it rather than widen it. */
		grid-template-columns: minmax(0, 1fr);
		place-items: center;
		border: var(--enc-border-tube) solid var(--enc-color-surface-tv-frame);
		background: var(--enc-pattern-tv-picture);
		box-shadow: var(--enc-depth-toast);
	}
	:global(html[data-phase='late']) .tvbig {
		background: var(--enc-pattern-tv-picture-late);
	}
	/* C-05's washes: the song's colours, or the night's one colour; the visualizer keeps the picture, bars at its foot. */
	.tvbig[data-behind='beat'] {
		background: var(--enc-pattern-look-beat);
	}
	.tvbig[data-behind='one'] {
		background: var(--enc-pattern-look-one);
	}
	.viz {
		position: absolute;
		inset: 45% 0 0;
		display: flex;
		align-items: flex-end;
		gap: 1cqi;
		padding: 0 3cqi;
		opacity: var(--enc-opacity-faint);
	}
	.viz i {
		flex: 1;
		border-radius: var(--enc-radius-xs) var(--enc-radius-xs) 0 0;
		background: var(--enc-color-sign-cyan-dim);
	}
	.viz i:nth-child(2) {
		background: var(--enc-color-sign-pink-dim);
	}
	.viz i:nth-child(4) {
		background: var(--enc-color-sign-orange-dim);
	}
	/* Positioned, so the words paint over the visualizer's bars. */
	.lines {
		position: relative;
		grid-row: 2;
		display: grid;
		gap: 1.5cqi;
		justify-items: center;
		text-align: center;
		padding: 0 7cqi;
		inline-size: 100%;
	}
	.lines p {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		line-height: var(--enc-font-line-height-tight);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-size-preview-lyric);
	}
	.lines p.dim {
		color: var(--enc-color-text-dim);
		font-size: var(--enc-size-preview-lyric-dim);
		font-weight: var(--enc-font-weight-semibold);
	}
	.sz-big .lines p {
		font-size: var(--enc-size-preview-lyric-big);
	}
	.sz-big .lines p.dim {
		font-size: var(--enc-size-preview-lyric-big-dim);
	}
	.sz-huge .lines p {
		font-size: var(--enc-size-preview-lyric-huge);
	}
	.sz-huge .lines p.dim {
		font-size: var(--enc-size-preview-lyric-huge-dim);
	}
	.ft-plain .lines p {
		font-family: var(--enc-font-family-body);
		font-stretch: normal;
	}
	.sg {
		color: var(--c);
	}
	.dot {
		display: inline-block;
		inline-size: 0.32em;
		block-size: 0.32em;
		border-radius: 50%;
		background: var(--c);
		vertical-align: 0.7em;
		margin: 0 0.08em;
	}
	.who {
		grid-row: 1;
		justify-self: start;
		margin: 3cqi 3cqi 1.5cqi;
		font-size: var(--enc-font-size-phone-min);
	}
	/* Not positioned, so an absolute item in it places against the picture. */
	.overlay {
		grid-row: 3;
		justify-self: stretch;
		display: flex;
		align-items: flex-end;
		gap: var(--enc-space-3xs);
		padding: 1.5cqi 3cqi 5cqi;
		pointer-events: none;
	}
</style>
