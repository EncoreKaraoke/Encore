<script lang="ts">
	// Song colours' canvas and its loop; the renderers are pure functions in `visualizers.ts`. This is the SECOND rAF
	// loop on the TV, so three costs are managed: the draw is capped at ~30fps because the lyric ball keeps the stronger
	// claim on the frame budget, the backing store is REDUCED and stretched by CSS, and `playing` going false CANCELS
	// the frame rather than merely hiding the canvas. Its time is the lyrics' own: the song position, extrapolated
	// between ticks by `drawPosition` exactly as the reel is. See docs/FRONTEND.md#the-visualizer-stage.
	import { VISUALIZER_RENDERERS } from './visualizers';
	import { frameDue, shouldAnimate } from './visualizer-loop';
	import { parseSongVisual, swellAt, type SongVisual } from './song-colours';
	import { drawPosition } from '$lib/playhead';
	import { MediaQuery } from 'svelte/reactivity';
	import type { TvVisualizerId } from '$lib/contract';

	interface Props {
		/** Which shape to run. */
		variant: TvVisualizerId;
		/** Room hue, the colours of a song with no palette, inside the stage legibility bound. */
		hue: number;
		/** The song on stage, whose `derived/visual` record carries its palette and envelope. */
		mediaId?: string;
		/** The song position the lyrics read, and whether it is advancing. False stops the loop entirely. */
		positionSec?: number;
		playing?: boolean;
		/** The lyrics' display lead, so the swell and the ball land together. */
		leadSec?: number;
	}
	let { variant, hue, mediaId, positionSec = 0, playing = true, leadSec = 0 }: Props = $props();

	/** Backing-store scale. 0.5 = quarter the pixels to fill. */
	const SCALE = 0.5;
	/** ~30fps. */
	const FRAME_MS = 33;

	let canvas = $state<HTMLCanvasElement | null>(null);
	let visual = $state<SongVisual | null>(null);

	// A missing record (a song made before song colours, or a 404) is the room's hue with no swell, never an error.
	$effect(() => {
		const id = mediaId;
		visual = null;
		if (!id) return;
		let live = true;
		fetch(`/media/derived/visual/${encodeURIComponent(id)}.json`)
			.then((r) => (r.ok ? r.json() : null))
			.then((v) => live && (visual = parseSongVisual(v)))
			.catch(() => {});
		return () => void (live = false);
	});

	// The anchor, plain lets so a position tick does not restart the loop. Read in ONE effect with `playing`, so a
	// resume re-anchors rather than adding the whole pause (docs/FRONTEND.md#a-dependency-set-is-not-a-value).
	let anchorPos = 0;
	let anchorPlaying = false;
	let anchoredAt = 0;
	$effect(() => {
		anchorPos = positionSec;
		anchorPlaying = playing;
		anchoredAt = performance.now();
	});

	/* A REACTIVE query, not a CSS one, because the thing to disable is a JS LOOP, and reading `.current` inside the
	   effect is what makes an OS toggle mid-party cancel it. SSR-safe given the explicit fallback. */
	const reducedMotion = new MediaQuery('prefers-reduced-motion: reduce', false);

	$effect(() => {
		// Read every reactive input SYNCHRONOUSLY here so the effect TRACKS it: read only inside `render()`, which runs
		// from the rAF callback, an `$effect` subscribes to nothing and a change is dropped until a remount.
		const activeVariant = variant;
		const activeHue = hue;
		const song = visual;
		const lead = leadSec;
		const isPlaying = playing;
		const reduced = reducedMotion.current;
		const el = canvas;
		if (!el) return;
		const ctx = el.getContext('2d');
		if (!ctx) return; // no 2d context (ancient browser) → the layer's black floor is what shows

		// A TV does not change size mid-song, but a dev window does.
		const size = () => {
			const r = el.getBoundingClientRect();
			el.width = Math.max(1, Math.round(r.width * SCALE));
			el.height = Math.max(1, Math.round(r.height * SCALE));
		};
		size();
		window.addEventListener('resize', size);

		const render = (nowMs: number) => {
			const t =
				drawPosition({ positionSec: anchorPos, playing: anchorPlaying, anchoredAtMs: anchoredAt, nowMs }) + lead;
			VISUALIZER_RENDERERS[activeVariant](ctx, {
				t,
				hue: activeHue,
				w: el.width,
				h: el.height,
				swell: swellAt(song, t),
				palette: song?.palette
			});
		};

		if (!shouldAnimate(isPlaying, reduced)) {
			// One frame, then nothing: a still backdrop is legitimate, and a moving one behind lyrics is what a
			// reduced-motion preference is asking us not to do.
			render(performance.now());
			return () => window.removeEventListener('resize', size);
		}

		let raf = 0;
		let last: number | null = null;
		const tick = (now: number) => {
			if (frameDue(now, last, FRAME_MS)) {
				last = now;
				render(now);
			}
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);

		return () => {
			cancelAnimationFrame(raf);
			window.removeEventListener('resize', size);
		};
	});
</script>

<!-- aria-hidden: decoration behind the words, carrying nothing the song does not already convey. -->
<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		/* The backing store is smaller than the box (SCALE); CSS stretches it back up. */
		display: block;
	}
</style>
