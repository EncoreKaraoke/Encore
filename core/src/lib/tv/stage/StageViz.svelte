<!-- D-44 `tvBehind: 'viz'` on T-04 (#2558): the visualizer band behind the lyrics. With the box's `beat-visualizer`
  extra on (D-48, SHARED §13.1) it is a <canvas> of the song's level at 30 fps, one frame user that leaves when it
  unmounts (frame.ts holds it while the page is hidden). Off, the base fallback: the same band painted once as a static
  gradient in the phase accent at the song's mean level, with no canvas, no frame user and no layer.
  shortcut: no TV sees `live` yet: `TvSnapshot.extras` stays empty until ENC-TVX-005; its browser test goes with it. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { onFrame } from '../frame';
	import { barsAt, meanLevel } from '../behind';
	import type { SongClock } from './lyricsEngine';

	let {
		live,
		energy,
		clock = null
	}: {
		live: boolean;
		/** The song's level, one value 0..255 per second (`Now.beat.energy`). */
		energy: readonly number[];
		clock?: SongClock | null;
	} = $props();

	const BARS = 24;
	const level = $derived(meanLevel(energy));

	let canvas: HTMLCanvasElement | undefined = $state();
	$effect(() => {
		const el = canvas;
		const c = clock;
		if (!live || !el || !c) return;
		const ctx = el.getContext('2d');
		if (!ctx) return;
		const accent = getComputedStyle(el).color;
		const draw = () => {
			// Resized only when the box changes: setting a canvas's size clears and reallocates it.
			if (el.width !== el.clientWidth) el.width = el.clientWidth;
			if (el.height !== el.clientHeight) el.height = el.clientHeight;
			const [w, h] = [el.width, el.height];
			ctx.clearRect(0, 0, w, h);
			ctx.fillStyle = accent;
			const bars = barsAt(energy, c.songSec(), BARS);
			const step = w / BARS;
			bars.forEach((v, i) => {
				const bh = Math.max(2, v * h);
				ctx.fillRect(i * step + step * 0.2, h - bh, step * 0.6, bh);
			});
		};
		// Each frame reads the newest `energy`; a broadcast's new array never re-registers the frame user.
		untrack(draw);
		return onFrame(draw, { fps: 30 });
	});
</script>

{#if live}
	<canvas class="viz" bind:this={canvas} aria-hidden="true" data-viz="live"></canvas>
{:else}
	<div class="viz still" aria-hidden="true" data-viz="still" style:--level={level}></div>
{/if}

<style>
	/* The band under the lyric stack, behind it: low and soft, so the words keep their contrast (TV-70). */
	.viz {
		position: absolute;
		inset-inline: 0;
		inset-block-end: 0;
		block-size: 40%;
		inline-size: 100%;
		color: color-mix(in srgb, var(--enc-phase-accent) calc(45% * var(--enc-phase-glow-strength, 1)), transparent);
		pointer-events: none;
	}
	/* A glow rising from the band's foot to the song's mean level, in 24 bars like the live one's: soft, never a
	   block. The gaps are painted the night's colour (Visualizer has no song wash), so no mask and no layer. */
	.still {
		background:
			repeating-linear-gradient(to right, transparent 0 2.5%, var(--enc-phase-bg) 2.5% 4.1667%),
			linear-gradient(to top, currentColor, transparent calc(var(--level) * 100%));
	}
</style>
