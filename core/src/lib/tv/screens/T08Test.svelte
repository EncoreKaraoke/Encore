<!-- T-08 Test screen (screens/tv/T-08): while someone runs setup on Ready for tonight, the test tone and a size check.
  Left, the sound ring, which pulses only while the tone plays (TvApp plays it), and the ask; right, a dashed box of
  the sizes the room will read: a current lyric with its first words sung, a dim one, and the smallest sentence. No
  notices, band or host chip; nothing to focus. At font scale 1.3 the dim sample gives way first (§3). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv-screens';
	import Sound from '$lib/components/enc/icons/Sound.svelte';
	import TvQr from '../qr/TvQr.svelte';
	import { joinShow } from '../on-screen';
	import LyricRow from '../stage/LyricRow.svelte';
	import { watchFit } from '../fit';

	let { tv, tone }: { tv: TvSnapshot; tone: boolean } = $props();

	const c = t.tv.t08;
	const cur = { id: 'sample-cur', rows: c.sample.cur, part: null };
	const next = { id: 'sample-next', rows: c.sample.next, part: null };
	// shortcut: the sung share is by characters, ending in the space after the words; the engine (ENC-TVF-010) measures
	// word edges, and this screen moves to it if a font ever cuts a letter here.
	const sung = (c.sample.sung.length + 0.5) / c.sample.cur[0].length / c.sample.cur.length;

	// §3: a box taller than its cell drops the dim sample first, then the kicker; the samples the room reads stay.
	// Measured on a change, never per frame (TVS-15).
	let box = $state<HTMLElement>();
	$effect(() => {
		if (!box) return;
		const b = box;
		const drop = [b.querySelector<HTMLElement>(".ly[data-role='next']")!, b.querySelector<HTMLElement>('.kicker')!];
		const last = b.lastElementChild!;
		// The box is held to its cell, so its words overflow it when they don't fit: the last one ends past its padding.
		const over = () => {
			const cs = getComputedStyle(b);
			const end = b.getBoundingClientRect().bottom - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth);
			return last.getBoundingClientRect().bottom > end + 0.5;
		};
		const fit = watchFit(b, () => {
			for (const el of drop) el.hidden = false;
			for (const el of drop) if (over()) el.hidden = true;
		});
		return () => fit.stop();
	});
</script>

<div class="test">
	<div class="left">
		<div class="tone">
			<span class="ring" data-tone={tone ? 'on' : 'off'}><Sound aria-hidden="true" /></span>
			<h1 class="title">{c.title}</h1>
			<p class="body" data-tv-text="body">{c.body}</p>
		</div>
	</div>
	<div class="cell">
		<div class="sizes" bind:this={box}>
			<p class="kicker">{c.sizeKicker}</p>
			<LyricRow line={cur} role="cur" sung={sung} />
			<LyricRow line={next} role="next" />
			<p class="small" data-tv-text="body">{c.smallest}</p>
		</div>
	</div>
	<div class="qr">
		<TvQr
			svg={tv.room.qrSvg}
			code={tv.room.code}
			size="tv-corner"
			show={joinShow(tv.room.settings.tvOnScreen, false)}
		/>
	</div>
</div>

<style>
	/* §3: content from y 120 (below the corner QR) to the safe frame's foot; .7fr / 1.6fr, 32 apart. */
	.test {
		--top: calc(7.5rem - var(--enc-size-tv-safe-y));
		display: grid;
		grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.6fr);
		grid-template-rows: minmax(0, 1fr);
		gap: var(--enc-space-2xl);
		block-size: 100%;
	}
	/* The tone is centred from y 120 down; at a larger font scale it rises into the free space beside the corner QR
	   rather than past the safe frame's foot: the spacer above it is the one thing that shrinks. */
	.left {
		display: flex;
		flex-direction: column;
		min-block-size: 0;
	}
	.left::before {
		content: '';
		flex: 0 1 var(--top);
	}
	.tone {
		display: grid;
		flex: none;
		justify-items: start;
		gap: var(--enc-space-base);
		margin-block: auto;
	}
	/* 120 × 120, a 3 px ring in accent.add around a 60 px sound icon; no glow. Painted above its neighbours (the current
	   lyric row is at 1), so the pulse's layer promotes nothing it overlaps (TV-71). */
	.ring {
		position: relative;
		z-index: 2;
		display: grid;
		place-items: center;
		inline-size: 7.5rem;
		block-size: 7.5rem;
		color: var(--enc-color-accent-add);
	}
	.ring :global(svg) {
		inline-size: 50%;
		block-size: 50%;
	}
	.ring::before {
		content: '';
		position: absolute;
		inset: 0;
		border: var(--enc-border-tube-pressed) solid var(--enc-color-accent-add);
		border-radius: 50%;
	}
	/* TVS-27: the ring's beat, on one element, only while the tone plays; at rest nothing runs (0 layers). */
	.ring[data-tone='on']::before {
		animation: pulse calc(var(--enc-motion-beat-default) * 2) var(--enc-motion-easing-out) infinite;
	}
	@media (prefers-reduced-motion: reduce) {
		.ring[data-tone='on']::before {
			animation: none;
		}
	}
	@keyframes pulse {
		from {
			transform: scale(1);
			opacity: 1;
		}
		to {
			transform: scale(var(--enc-motion-beat-ring-scale));
			opacity: 0;
		}
	}
	.title {
		margin: 0;
		font-size: var(--enc-font-size-tv960-heading);
		line-height: 1.05;
	}
	.body,
	.kicker,
	.small {
		margin: 0;
		font-size: var(--enc-font-size-tv960-body);
		line-height: 1.15;
	}
	.body,
	.kicker {
		color: var(--enc-color-text-secondary);
	}
	/* The cell is the row's height, so the fit has a fixed box to measure the samples against. */
	.cell {
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		align-items: center;
		min-block-size: 0;
		padding-block-start: var(--top);
		box-sizing: border-box;
	}
	.sizes {
		display: grid;
		gap: 0.8rem;
		max-block-size: 100%;
		padding: var(--enc-space-base) 1.1875rem;
		border: var(--enc-border-hairline) dashed var(--enc-color-border-strong);
		border-radius: var(--enc-radius-tv-row);
		box-sizing: border-box;
	}
	.sizes > :global([hidden]) {
		display: none;
	}
	/* Each sample row as wide as its words, so the sung share is a share of the words, not of the box. */
	.sizes :global(.ly .text) {
		justify-items: start;
	}
	.qr {
		position: absolute;
		inset-block-start: 0;
		inset-inline-end: 0;
	}
</style>
