<!-- D-48 `beat-visualizer` (SHARED §13.1): the <canvas> of the song's level behind T-04's lyrics, at 30 fps on one
  frame user that leaves when it unmounts (frame.ts holds it while the page is hidden). Loaded only while the extra is
  on (`tv/extras/load.ts`, TV-65), so the base `/tv` chunk carries none of it. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { onFrame } from '../../frame';
	import { barsAt } from '../../behind';
	import type { SongClock } from '../../stage/lyricsEngine';

	let {
		energy,
		clock = null
	}: {
		/** The song's level, one value 0..255 per second (`Now.beat.energy`). */
		energy: readonly number[];
		clock?: SongClock | null;
	} = $props();

	const BARS = 24;

	let canvas: HTMLCanvasElement | undefined = $state();
	$effect(() => {
		const el = canvas;
		const c = clock;
		if (!el || !c) return;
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

<canvas class="viz" bind:this={canvas} aria-hidden="true" data-viz="live"></canvas>

<style>
	/* StageViz's band box, drawn live. */
	.viz {
		position: absolute;
		inset-inline: 0;
		inset-block-end: 0;
		block-size: 40%;
		inline-size: 100%;
		color: color-mix(in srgb, var(--enc-phase-accent) calc(45% * var(--enc-phase-glow-strength, 1)), transparent);
		pointer-events: none;
	}
</style>
