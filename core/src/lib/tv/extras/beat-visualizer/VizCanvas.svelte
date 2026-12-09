<!-- D-48 `beat-visualizer` (SHARED §13.1): the <canvas> of the song's level behind T-04's lyrics, at 30 fps on one
  frame user that leaves when it unmounts (frame.ts holds it while the page is hidden). Loaded only while the extra is
  on (`tv/extras/load.ts`, TV-65), so the base `/tv` chunk carries none of it. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { onFrame } from '../../frame';
	import { barsAt } from '../../behind';
	import { probe, tvHints } from '../../debug';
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
	// 30 fps at the box's own size, unless the Android shell's debug build asks otherwise (#2204). `dbg.vizFps=0` never
	// mounts this (StageViz).
	const fps = tvHints().vizFps || 30;
	const scale = tvHints().vizScale ?? 1;

	let canvas: HTMLCanvasElement | undefined = $state();
	$effect(() => {
		const el = canvas;
		const c = clock;
		if (!el || !c) return;
		const ctx = el.getContext('2d');
		if (!ctx) return;
		const accent = getComputedStyle(el).color;
		// The box's size, from a ResizeObserver rather than read in the frame: reading clientWidth inside rAF forces a
		// layout every frame the lyric wipe has dirtied (TVS-38). Setting a canvas's size clears it, so only on a change.
		const fit = (boxW: number, boxH: number) => {
			const [w, h] = [Math.round(boxW * scale), Math.round(boxH * scale)];
			if (el.width !== w) el.width = w;
			if (el.height !== h) el.height = h;
			probe.viz = { fps, canvasW: w, canvasH: h };
		};
		fit(el.clientWidth, el.clientHeight);
		const resize = new ResizeObserver(([e]) => {
			if (e) fit(Math.round(e.contentRect.width), Math.round(e.contentRect.height));
		});
		resize.observe(el);
		const draw = () => {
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
		const stop = onFrame(draw, { fps });
		return () => {
			stop();
			resize.disconnect();
			probe.viz = null;
		};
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
